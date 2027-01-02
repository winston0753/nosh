/**
 * The dish routes of the server, on top of `NoshClient`, which owns the address,
 * the token and the request itself.  This adds a time limit, careful repeats, and
 * errors sorted by what the app can do about them.  Nothing here is logged.
 */

import type { NoshClient } from '../api/client';
import type {
  DishResponse, DishResponseResult, DishSummary, MealAnswer, Onboarding, OnboardingUpdate, OptionsRequest, PendingMeal, PickOptions,
  Schedule, ScheduleUpdate, ServerArea, ServerMeal, ServerSession, SessionRequest,
} from './types';

export type ServerErrorKind =
  /** Not reached, or not in time.  What was sent may still have arrived. */
  | 'offline'
  | 'signed_out'
  /** The phone shows something the server has moved on from: open the session again. */
  | 'stale'
  /** The server refused what was sent. */
  | 'validation'
  | 'server';

export class ServerError extends Error {
  constructor(
    readonly kind: ServerErrorKind,
    readonly code: string,
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'ServerError';
  }
}

/**
 * Typed names that the server would refuse, said before anything is kept.  Close to `_clean_name` in its
 * `meals/schemas.py`, not the same: a rare one that passes here is refused there, and the user is told then.
 */
export function checkDishName(typed: string): void {
  const name = typed.normalize('NFC').trim().replace(/\s+/g, ' ');
  const signs = [...name];
  // Control characters, and half an emoji.
  const bad = [...typed].some((c) => /^[\u0000-\u001f\u007f-\u009f\ud800-\udfff]$/.test(c));
  // Characters that show nothing.
  const visible = name.replace(/[\s\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '');
  if (bad || !visible) throw new ServerError('validation', 'unreadable_name', null, 'The dish name has characters that cannot be saved');
  if (signs.length > 120) throw new ServerError('validation', 'long_name', null, 'The dish name is too long');
}

/** The server sleeps when idle, so a first answer can take several seconds. */
export const TIMEOUT_MS = 20_000;
const RETRY_AFTER_MS: readonly number[] = [500, 1500];
/** A proxy's words for "not up yet". */
const WAKING = new Set([502, 503, 504]);
const MOVED_ON = new Set(['proposal_stale', 'conflict', 'invalid_state_transition', 'not_found']);
const PAGE = 100;

export function sortError(e: unknown): ServerError {
  if (e instanceof ServerError) return e;
  const { code = 'unknown', status = null } = (typeof e === 'object' && e !== null ? e : {}) as { code?: string; status?: number | null };
  const message = e instanceof Error ? e.message : '';
  // NoshClient had no token to send.  A real sign-out takes the client away, so this is an
  // old token that could not be renewed, which is what happens without a connection.
  if (code === 'unauthenticated') return new ServerError('offline', 'no_token', null, message);
  if (typeof status !== 'number') return new ServerError('offline', 'network', null, message);
  if (status === 401) return new ServerError('signed_out', code, status, message);
  if (MOVED_ON.has(code)) return new ServerError('stale', code, status, message);
  if (status === 400 || status === 422) return new ServerError('validation', code, status, message);
  return new ServerError('server', code, status, message);
}

/** Asked for too soon or too often: worth another try later. */
const LATER = new Set([401, 408, 429]);

/**
 * The server itself said no, and will say the same next time.  Only with one of its own
 * codes: a proxy on the way can answer 403 or 404 too.
 */
export const isRefusal = (e: ServerError) => e.status !== null && e.status >= 400 && e.status < 500 && !LATER.has(e.status) && e.code !== 'unknown';

const passing = (e: ServerError) => e.code === 'network' || (e.status !== null && WAKING.has(e.status));
/** Ends early when `signal` does. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done) => {
    const end = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      done();
    };
    const timer = setTimeout(end, ms);
    signal?.addEventListener('abort', end);
  });

/** The same for the same answer to the same pick, so that a repeat is recognised. */
export const responseId = (proposalId: string, response: DishResponse) => `${proposalId}:${response}`;

export class ServerApi {
  constructor(private readonly client: NoshClient) {}

  private async once<T>(path: string, options: RequestInit, outer?: AbortSignal, onStatus?: (status: number) => void): Promise<T> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop = () => abort.abort();
    // A race, because reading the token can hang too, and that cannot be aborted.
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => {
        fail(new ServerError('offline', 'timeout', null, 'No answer in time'));
        abort.abort();
      }, TIMEOUT_MS);
      stop = () => {
        fail(new ServerError('offline', 'aborted', null, 'No longer wanted'));
        abort.abort();
      };
    });
    if (outer?.aborted) stop();
    outer?.addEventListener('abort', stop);
    try {
      return await Promise.race([this.client['request']<T>(path, { ...options, signal: abort.signal }, onStatus), late]);
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', stop);
    }
  }

  /** For calls that may be repeated: a repeat finds the first one's result, or does the same thing again. */
  private async call<T>(path: string, options: RequestInit = {}, signal?: AbortSignal, onStatus?: (status: number) => void): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.once<T>(path, options, signal, onStatus);
      } catch (e) {
        const error = sortError(e);
        if (signal?.aborted || attempt >= RETRY_AFTER_MS.length || !passing(error)) throw error;
        await pause(RETRY_AFTER_MS[attempt], signal);
        if (signal?.aborted) throw error;
      }
    }
  }

  private send<T>(method: 'POST' | 'PUT', path: string, body: object, signal?: AbortSignal): Promise<T> {
    return this.call<T>(path, { method, body: JSON.stringify(body) }, signal);
  }

  // --- Onboarding and settings

  getOnboarding(signal?: AbortSignal): Promise<Onboarding> {
    return this.call('/v1/me/onboarding', {}, signal);
  }

  putOnboarding(body: OnboardingUpdate): Promise<Onboarding> {
    return this.send('PUT', '/v1/me/onboarding', body);
  }

  /** Well-known dishes from every region, to pin. */
  async listKnownDishes(limit = 30, signal?: AbortSignal): Promise<DishSummary[]> {
    return (await this.call<{ dishes: DishSummary[] }>(`/v1/onboarding/dishes?limit=${limit}`, {}, signal)).dishes;
  }

  /** `query` needs 2 to 80 characters. */
  async searchDishes(query: string, limit = 20, signal?: AbortSignal): Promise<DishSummary[]> {
    const q = encodeURIComponent(query.trim());
    return (await this.call<{ dishes: DishSummary[] }>(`/v1/dishes/search?q=${q}&limit=${limit}`, {}, signal)).dishes;
  }

  getSchedule(signal?: AbortSignal): Promise<Schedule> {
    return this.call('/v1/me/meal-schedule', {}, signal);
  }

  /** Replaces the whole schedule: a meal left out is removed. */
  putSchedule(body: ScheduleUpdate): Promise<Schedule> {
    return this.send('PUT', '/v1/me/meal-schedule', body);
  }

  async listAreas(signal?: AbortSignal): Promise<ServerArea[]> {
    return (await this.call<{ areas: ServerArea[] }>('/v1/areas', {}, signal)).areas;
  }

  // --- Leaving.  Both may be repeated.

  /** Everything Nosh knows about the account; the sign-in stays. */
  deleteData(): Promise<void> {
    return this.call('/v1/me/product-data', { method: 'DELETE' });
  }

  /** The same, and the sign-in. */
  deleteAccount(): Promise<void> {
    return this.call('/v1/me/account', { method: 'DELETE' });
  }

  // --- Picks

  /** What the server could pick now.  It changes nothing. */
  listOptions(body: OptionsRequest, signal?: AbortSignal): Promise<PickOptions> {
    return this.send('POST', '/v1/suggestion-options', body, signal);
  }

  /** Opens the lunch's session, or returns the one there is after checking its pick again. */
  openSession(body: SessionRequest, signal?: AbortSignal): Promise<ServerSession> {
    return this.send('POST', '/v1/suggestion-sessions', body, signal);
  }

  /** For this lunch only. */
  raisePrice(sessionId: string, cents: number, offeringId?: string): Promise<ServerSession> {
    const body = { price_limit_cents: cents, ...(offeringId !== undefined && { offering_id: offeringId }) };
    return this.send('POST', `/v1/suggestion-sessions/${sessionId}/price-raise`, body);
  }

  /** `offeringId` only with `another`. */
  respond(proposalId: string, response: DishResponse, offeringId?: string): Promise<DishResponseResult> {
    return this.send('POST', `/v1/proposals/${proposalId}/responses`, {
      response,
      client_event_id: responseId(proposalId, response),
      ...(offeringId !== undefined && { offering_id: offeringId }),
    });
  }

  // --- After lunch.  The first answer stays, so repeats are safe.

  listPending(signal?: AbortSignal): Promise<PendingMeal[]> {
    return this.call('/v1/meals/pending', {}, signal);
  }

  /** The whole journal, newest first. */
  async listMeals(signal?: AbortSignal): Promise<ServerMeal[]> {
    const all: ServerMeal[] = [];
    for (;;) {
      const cursor = all.length ? `&cursor=${all[all.length - 1].id}` : '';
      const page = await this.call<ServerMeal[]>(`/v1/meals?limit=${PAGE}${cursor}`, {}, signal);
      all.push(...page);
      if (page.length < PAGE) return all;
    }
  }

  /** The other dishes of an accepted pick's restaurant, by name. */
  async listOtherDishes(proposalId: string, signal?: AbortSignal): Promise<DishSummary[]> {
    return (await this.call<{ dishes: DishSummary[] }>(`/v1/meals/options?proposal_id=${proposalId}`, {}, signal)).dishes;
  }

  /**
   * `created`: this request made the meal, so it says what was sent.  Otherwise it was there
   * already: from another phone, or from an earlier try whose reply was lost.
   */
  async confirmMeal(proposalId: string, answer: MealAnswer, signal?: AbortSignal): Promise<{ meal: ServerMeal; created: boolean }> {
    let status = 0;
    const body = JSON.stringify({ proposal_id: proposalId, ...answer });
    const meal = await this.call<ServerMeal>('/v1/meals', { method: 'POST', body }, signal, (s) => (status = s));
    return { meal, created: status === 201 };
  }

  /** null: the question was skipped. */
  answerEnjoyment(mealId: string, enjoyed: boolean | null, signal?: AbortSignal): Promise<ServerMeal> {
    return this.send('POST', `/v1/meals/${mealId}/enjoyment`, { enjoyed }, signal);
  }

  /** The whole answer again.  `key` is a UUID, the same for every try of one correction. */
  correctMeal(mealId: string, key: string, answer: MealAnswer, enjoyed: boolean | null): Promise<ServerMeal> {
    return this.send('POST', `/v1/meals/${mealId}/corrections`, {
      key, ...answer, enjoyed: answer.outcome === 'didnt_go' ? null : enjoyed,
    });
  }
}

/** Title and words for an alert after something could not be saved. */
export function saveProblem(e: unknown): [title: string, body: string] {
  const error = sortError(e);
  if (error.code === 'long_name') return ['Could not save', 'That name is too long. Please use up to 120 characters.'];
  if (error.code === 'unreadable_name') return ['Could not save', 'Nosh can’t read some of those characters. Please type the dish again.'];
  switch (error.kind) {
    case 'offline':
      return ['No connection', 'Nosh can’t tell whether that was saved. Check your connection and try again; doing it twice does no harm.'];
    case 'signed_out':
      return ['You’re signed out', 'That was not saved. Sign in again, then try once more.'];
    case 'stale':
      return ['This has changed', 'That was not saved. Please look at what is there now.'];
    case 'validation':
      return ['Could not save', 'Nosh could not use that answer. Please check it and try again.'];
    case 'server':
      return ['Could not save', 'Nosh is having trouble. Please try again in a minute.'];
  }
}
