/**
 * After-lunch answers on their way to the server (D078).  Each is written on the phone
 * before it is sent, and removed only when the server has taken it or has said that it
 * never will.  Repeating one is safe: the first answer stays (D068).
 *
 * Only these answers are kept, no other change (D048).  They belong to one account each,
 * and hold no position, no distance, no token and no email address.
 */

import { normalizeDishName, type KeyValueStorage, type PickSnapshot } from '../personal/events';
import { isRefusal, sortError, type ServerApi } from './api';
import type { DishSummary, MealAnswer, ServerMeal } from './types';

/** By account number. */
export const ANSWERS_KEY = 'nosh.server.answers.v1';

export interface KeptAnswer {
  windowKey: string;
  proposalId: string;
  /** When the user answered. */
  at: string;
  /** What the card showed at Go: the lunch may not be loaded when the app starts again. */
  go: PickSnapshot;
  /** What was eaten; null once the server has it. */
  answer: MealAnswer | null;
  /** The catalog dish of `answer`, where the phone knows it. */
  dish: DishSummary | null;
  /** The server's meal; null until it has taken `answer`. */
  meal: ServerMeal | null;
  /** null: not answered yet.  `enjoyed` null: skipped. */
  enjoyment: { enjoyed: boolean | null } | null;
}

type Book = Record<string, KeptAnswer[]>;

const strings = (...v: unknown[]) => v.every((x) => typeof x === 'string');
const isAnswer = (a: Partial<Record<'outcome' | 'dish_id' | 'dish_name', unknown>> | null | undefined) =>
  a?.outcome === 'ate_pick' || a?.outcome === 'didnt_go' || (a?.outcome === 'ate_other' && (typeof a.dish_id === 'number' || typeof a.dish_name === 'string'));
const isMeal = (m: Partial<ServerMeal> | null | undefined) => !!m && strings(m.id, m.proposal_id, m.meal_window_key, m.confirmed_at, m.place_name, m.outcome);

/** The parts without which the screens or the sender would fail: one broken entry must not stop the app at every start. */
const isKept = (v: unknown): v is KeptAnswer => {
  const k = v as Partial<KeptAnswer> | null;
  if (!k || !strings(k.windowKey, k.proposalId, k.at, k.go?.dishName, k.go?.restaurant) || typeof k.go?.dishId !== 'number' || typeof k.go.minute !== 'number') return false;
  if (k.dish && !(typeof k.dish.id === 'number' && typeof k.dish.name === 'string')) return false;
  if (k.enjoyment && ![true, false, null].includes(k.enjoyment.enjoyed)) return false;
  return k.answer ? isAnswer(k.answer) && (!k.meal || isMeal(k.meal)) : !!k.enjoyment && isMeal(k.meal);
};

// One change after another: each reads what is there and writes all of it.
let queue: Promise<unknown> = Promise.resolve();

function edit(storage: KeyValueStorage, userId: string, change: (was: KeptAnswer[]) => KeptAnswer[]): Promise<KeptAnswer[]> {
  const work = async () => {
    const raw = await storage.getItem(ANSWERS_KEY);
    let book: Book = {};
    try {
      const v: unknown = JSON.parse(raw ?? '{}');
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) book = v as Book;
    } catch {
      // Not readable, so there is nothing to send.
    }
    const was = Array.isArray(book[userId]) ? book[userId].filter(isKept) : [];
    const now = change(was);
    if (now === was) return was;
    const { [userId]: _, ...others } = book;
    const next: Book = now.length ? { ...others, [userId]: now } : others;
    if (Object.keys(next).length) await storage.setItem(ANSWERS_KEY, JSON.stringify(next));
    else await storage.removeItem(ANSWERS_KEY);
    return now;
  };
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

export const loadAnswers = (storage: KeyValueStorage, userId: string) => edit(storage, userId, (was) => was);
/** For an account whose data was erased. */
export const forgetAnswers = (storage: KeyValueStorage, userId: string) => edit(storage, userId, () => []).then(() => undefined);

/**
 * Whether a meal that was there already says what the user said here.  Another phone may have answered
 * first; then "did you enjoy it?" was about another dish and must not be sent.  Typed words
 * that the server knows as another name of a dish cannot be told from that, so they are not the same.
 */
export function sameAnswer(answer: MealAnswer, meal: ServerMeal): boolean {
  if (answer.outcome !== 'ate_other') return meal.outcome === answer.outcome;
  if ('dish_id' in answer) return meal.dish?.id === answer.dish_id;
  const words = (s: string | null) => normalizeDishName((s ?? '').normalize('NFC').replace(/’/g, "'"));
  return meal.outcome !== 'didnt_go' && [meal.dish_name, meal.dish?.name ?? null].some((name) => words(name) === words(answer.dish_name));
}

/** The pauses after one failed try, two, and so on. */
export const WAIT_MS: readonly number[] = [15_000, 30_000, 60_000, 120_000, 300_000, 600_000];
/** Other requests that succeed bring the next try forward, but not closer to the last one than this. */
export const MIN_GAP_MS = 5000;
/** A try that takes longer than this counts as "not sent yet" on screen. */
export const LATE_MS = 1500;

export interface Answers {
  list: readonly KeptAnswer[];
  /** They could not be sent at once: the screens say so. */
  late: boolean;
}

interface Hooks {
  onChange: (now: Answers) => void;
  /** The server has taken an answer.  Resolves when the screens have its meal. */
  onSaved: (meal: ServerMeal) => Promise<void>;
  /** An earlier sender has sent some of them: what the server has must be asked for. */
  onGone: () => void;
  /** The server will never take it, and it is gone from the phone. */
  onRefused: (kept: KeptAnswer) => void;
}

// One sender at a time, also when an account leaves and comes back during a request.
let line: Promise<unknown> = Promise.resolve();

/** Keeps and sends the answers of one account, for as long as it is signed in. */
export class AnswerSender {
  private list: readonly KeptAnswer[] = [];
  /** The phone's storage has been read, so that `list` is all there is. */
  private loaded = false;
  private late = false;
  private stopped = false;
  private held = false;
  private running = false;
  /** Ends the request under way, and its repeats, at `stop` and `hold`. */
  private abort = new AbortController();
  /** Asked to send while a try was under way. */
  private again = false;
  private failures = 0;
  /** The last try did not reach the server. */
  private unreached = false;
  private lastTry = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private due = Infinity;

  constructor(
    private readonly api: ServerApi,
    private readonly userId: string,
    private readonly storage: KeyValueStorage,
    private readonly hooks: Hooks,
  ) {}

  async start(): Promise<void> {
    await this.load().catch(() => undefined); // `send` tries again
    await this.send();
  }

  private async load(): Promise<void> {
    const { loaded, list: before } = this;
    await this.edit((was) => was);
    if (loaded && before.some((k) => !this.list.some((n) => n.proposalId === k.proposalId))) this.hooks.onGone();
    if (!loaded && this.list.length) this.set({ late: true }); // from an earlier run: they were not sent at once
  }

  /** The account has left the screen.  What is not sent stays on the phone. */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.abort.abort();
  }

  /**
   * While the account's data is being erased nothing is sent.  A request that has left the phone may
   * still arrive; its entry stays.  Gives the way back.
   */
  hold(): () => void {
    this.held = true;
    clearTimeout(this.timer);
    this.abort.abort();
    return () => {
      if (!this.held) return;
      this.held = false;
      this.abort = new AbortController();
      void this.send();
    };
  }

  /** Resolves once the answer is safe on the phone; it is sent after that.  The first answer stays. */
  async keep(answer: Omit<KeptAnswer, 'at' | 'meal' | 'enjoyment'>): Promise<void> {
    await this.edit((was) =>
      was.some((k) => k.proposalId === answer.proposalId) ? was : [...was, { ...answer, at: new Date().toISOString(), meal: null, enjoyment: null }],
    );
    void this.send();
  }

  /**
   * The same for "did you enjoy it?".  `known` gives the server's meal and its card, for a lunch
   * whose first answer has arrived.  False when neither the phone nor the server has that answer.
   */
  async keepEnjoyment(windowKey: string, enjoyed: boolean | null, known: () => { meal: ServerMeal; go: PickSnapshot } | null): Promise<boolean> {
    let found = true;
    await this.edit((was) => {
      const mine = was.find((k) => k.windowKey === windowKey);
      if (mine) return mine.enjoyment ? was : was.map((k) => (k === mine ? { ...k, enjoyment: { enjoyed } } : k));
      const there = known();
      found = there !== null;
      if (!there) return was;
      const { meal, go } = there;
      return [...was, { windowKey, proposalId: meal.proposal_id, at: new Date().toISOString(), go, answer: null, dish: meal.dish, meal, enjoyment: { enjoyed } }];
    });
    if (found) void this.send();
    return found;
  }

  /** Another request has just reached the server. */
  reached(): void {
    if (this.unreached && this.list.length && !this.running) this.plan(Math.max(0, this.lastTry + MIN_GAP_MS - Date.now()));
  }

  /** Tries now, one answer after another, oldest first.  Never throws. */
  async send(): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    if (!this.active || (this.loaded && !this.list.length)) return;
    this.running = true;
    clearTimeout(this.timer);
    this.due = Infinity;
    const slow = setTimeout(() => this.set({ late: true }), LATE_MS);
    let { signal } = this.abort;
    const turn = line.then(async () => {
      signal = this.abort.signal;
      // Each time: the sender before this one, from before a sign-out, may have sent some of them.
      await this.load();
      return this.tryAll(signal);
    });
    line = turn.catch(() => undefined);
    let done = false;
    try {
      done = await turn;
    } catch {
      // The phone's own storage failed.  Nothing is lost by sending again, after the usual pause.
    }
    clearTimeout(slow);
    this.running = false;
    if (this.stopped) return;
    this.set({ late: !done && this.list.length > 0 });
    // One that was broken off says nothing about the connection.
    if (done) this.failures = 0;
    else if (!signal.aborted) this.failures += 1;
    const now = this.again;
    this.again = false;
    if (this.loaded && !this.list.length) return;
    if (now || done) void this.send();
    else this.plan(WAIT_MS[Math.min(Math.max(this.failures, 1), WAIT_MS.length) - 1]);
  }

  private get active() {
    return !this.stopped && !this.held;
  }

  private plan(ms: number) {
    const at = Date.now() + ms;
    if (!this.active || at >= this.due) return;
    clearTimeout(this.timer);
    this.due = at;
    this.timer = setTimeout(() => void this.send(), ms);
  }

  private set(now: Partial<Answers>) {
    if (this.stopped) return;
    this.list = now.list ?? this.list;
    this.late = now.late ?? this.late;
    this.hooks.onChange({ list: this.list, late: this.late });
  }

  private async edit(change: (was: KeptAnswer[]) => KeptAnswer[]) {
    const list = await edit(this.storage, this.userId, change);
    this.loaded = true;
    // A meal that could not be written down is still known here.
    const meals = new Map(this.list.flatMap((k) => (k.answer && k.meal ? [[k.proposalId, k.meal]] : [])));
    this.set({ list: list.map((k) => (k.answer && !k.meal && meals.has(k.proposalId) ? { ...k, meal: meals.get(k.proposalId) ?? null } : k)) });
  }

  private change(kept: KeptAnswer, to: (k: KeptAnswer) => KeptAnswer | null) {
    return this.edit((was) => was.flatMap((k) => (k.proposalId === kept.proposalId ? (to(k) ?? []) : k)));
  }

  /** True when everything there was has been dealt with.  Throws when the phone's storage fails. */
  private async tryAll(signal: AbortSignal): Promise<boolean> {
    const failed = new Set<string>();
    this.unreached = false;
    for (;;) {
      const kept = this.list.find((k) => !failed.has(k.proposalId));
      if (!kept || !this.active) return failed.size === 0;
      this.lastTry = Date.now();
      let reply: { meal: ServerMeal; created: boolean };
      try {
        reply = await this.request(kept, signal);
      } catch (e) {
        if (signal.aborted) return false; // not sent, as far as anyone here knows: it stays
        const error = sortError(e);
        if (isRefusal(error)) {
          await this.change(kept, () => null);
          this.hooks.onRefused(kept);
          continue;
        }
        failed.add(kept.proposalId);
        // The others would fail in the same way.
        if (error.kind === 'offline' || error.kind === 'signed_out') {
          this.unreached = true;
          return false;
        }
        continue;
      }
      // Not in the `try`: what fails from here on is not the connection.
      await this.taken(kept, reply);
    }
  }

  private async request({ proposalId, answer, meal, enjoyment }: KeptAnswer, signal: AbortSignal): Promise<{ meal: ServerMeal; created: boolean }> {
    if (answer && !meal) return this.api.confirmMeal(proposalId, answer, signal);
    // `isKept` lets no entry through that has neither.
    return { meal: await this.api.answerEnjoyment((meal as ServerMeal).id, enjoyment?.enjoyed ?? null, signal), created: false };
  }

  /** The server has taken the part of `kept` that was sent. */
  private async taken(kept: KeptAnswer, { meal: saved, created }: { meal: ServerMeal; created: boolean }): Promise<void> {
    const { answer, meal } = kept;
    /** Whether "did you enjoy it?" is about the server's meal, and still to be sent. */
    const goesOn = (k: KeptAnswer) =>
      answer !== null && !meal && k.enjoyment !== null && saved.outcome !== 'didnt_go' && !saved.enjoyment_answered && (created || sameAnswer(answer, saved));
    // At once, so that the enjoyment stays on screen, and is not in doubt if the phone cannot write this down.
    this.set({ list: this.list.map((k) => (k.proposalId === kept.proposalId && goesOn(k) ? { ...k, meal: saved } : k)) });
    if (!this.stopped) await this.hooks.onSaved(saved);
    // The enjoyment may have been answered during the request.
    await this.change(kept, (k) => (goesOn(k) ? { ...k, answer: null, meal: saved } : null));
  }
}
