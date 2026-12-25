/**
 * A small server for tests that follows the contracts: one session for each lunch,
 * three picks, answers that can be repeated, picks that go stale.  It stands where
 * `fetch` is, so the real NoshClient talks to it.  Dishes and places are invented.
 */

import { NoshClient } from '../../api/client';
import { ServerApi } from '../api';
import type {
  Blocker, DishCard, DishResponse, DishResponseResult, DishSummary, FoodLimit, PendingMeal, PickKind, Plan, ServerMeal, ServerProposal, ServerSession,
  SessionState,
} from '../types';

export interface Offering {
  id: string;
  place: string;
  area: string;
  dish: number;
  cents: number | null;
  until: string | null;
  point: [number, number] | null;
  kind: PickKind;
  score: number;
  /** Withdrawn: it can no longer be eaten. */
  gone?: boolean;
}

const summary = (id: number, name: string, home_country: string): DishSummary => ({
  id, name, home_country, region: 'Invented', description: 'Invented.', us_familiarity: 2,
});
/** 10 to 13 are in the bundled fixture too; 90 and 91 only the server knows. */
export const DISHES: Record<number, DishSummary> = Object.fromEntries(
  [
    summary(10, 'Alpha Noodle Soup', 'Japan'),
    summary(11, 'Beta Broth Noodles', 'Vietnam'),
    summary(12, 'Gamma Rice Bowl', 'South Korea'),
    summary(13, 'Delta Taco Plate', 'Mexico'),
    summary(90, 'Iota Dumplings', 'China'),
    summary(91, 'Kappa Stew', 'Ghana'),
  ].map((d) => [d.id, d]),
);

export const AREA = 'san-mateo-downtown';
export const NEXT_AREA = 'burlingame-millbrae';
/** In downtown San Mateo. */
export const HERE = { latitude: 37.5655, longitude: -122.3235 };
export const north = (km: number): [number, number] => [HERE.latitude + km / 111.2, HERE.longitude];

const offering = (id: string, dish: number, score: number, far: number, more: Partial<Offering> = {}): Offering => ({
  id, place: `${id} House`, area: AREA, dish, cents: 1500, until: '15:00', point: north(far), kind: 'broader', score, ...more,
});
/** By score: far, near, third, fourth. */
export const OFFERINGS = (): Offering[] => [
  offering('far', 90, 1, 2.5),
  offering('near', 11, 0.9, 0.2),
  offering('third', 12, 0.5, 0.3, { until: null }),
  offering('fourth', 91, 0.4, 0.4),
];

interface Proposal {
  id: string;
  offering: Offering;
  answer: DishResponse | null;
  result: DishResponseResult | null;
  /** The system took it back. */
  replaced: boolean;
}
interface Session {
  id: string;
  key: string;
  area: string;
  state: SessionState;
  proposals: Proposal[];
  limit: number | null;
}
interface Account {
  onboarding: { state: 'pending' | 'complete'; limits: FoodLimit[]; loved: number[] };
  meals: Plan[];
  sessions: Session[];
  journal: ServerMeal[];
  corrections: Set<string>;
}

type Reply = { status: number; body: unknown };
/** `lost`: it arrives and is done, but no answer comes back. */
export type Fault = { path: RegExp; method?: string; times?: number; how: 'offline' | 'lost' | 'hang' | Reply };

const refuse = (status: number, code: string, message: string): Reply => ({ status, body: { code, message } });
const MAX = 3;

export class FakeServer {
  offerings = OFFERINGS();
  offline = false;
  /** Every answer takes this long. */
  delay = 0;
  faults: Fault[] = [];
  /** Tokens that no longer work. */
  expired = new Set<string>();
  blocked: Blocker[] = ['price', 'hours'];
  calls: { method: string; path: string; body: Record<string, unknown> | null; user: string }[] = [];
  private accounts: Record<string, Account> = {};
  private count = 0;

  install() {
    globalThis.fetch = jest.fn((url: string, init: RequestInit = {}) => this.fetch(String(url), init)) as unknown as typeof fetch;
  }

  api = (user = 'user-a') => new ServerApi(new NoshClient(user));

  account(user = 'user-a'): Account {
    return (this.accounts[user] ??= {
      onboarding: { state: 'complete', limits: [], loved: [] },
      meals: [lunchPlan()],
      sessions: [],
      journal: [],
      corrections: new Set(),
    });
  }

  sent(method: string, path: RegExp) {
    return this.calls.filter((c) => c.method === method && path.test(c.path));
  }

  withdraw(id: string) {
    this.offerings = this.offerings.map((o) => (o.id === id ? { ...o, gone: true } : o));
  }

  private async fetch(url: string, init: RequestInit): Promise<Response> {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const method = init.method ?? 'GET';
    const user = String((init.headers as Record<string, string>).Authorization).replace('Bearer ', '');
    const fault = this.faults.find((f) => f.path.test(path) && (!f.method || f.method === method) && (f.times ?? 1) > 0);
    if (fault) fault.times = (fault.times ?? 1) - 1;
    const wait = (ms: number) =>
      new Promise<void>((done, fail) => {
        const stop = () => fail(new Error('Aborted'));
        if (init.signal?.aborted) stop();
        init.signal?.addEventListener('abort', stop);
        if (Number.isFinite(ms)) setTimeout(done, ms);
      });
    if (this.offline || fault?.how === 'offline') throw new TypeError('Network request failed');
    if (fault?.how === 'hang') await wait(Infinity);
    if (this.delay) await wait(this.delay);
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    this.calls.push({ method, path, body, user });
    const reply = this.expired.has(user)
      ? { status: 401, body: { detail: 'Token has expired' } }
      : typeof fault?.how === 'object'
        ? fault.how
        : this.route(this.account(user), method, path, body ?? {});
    if (fault?.how === 'lost') throw new TypeError('Network request failed');
    // A copy, as on the wire.
    const text = JSON.stringify(reply.body);
    return { ok: reply.status < 400, status: reply.status, statusText: '', json: async () => JSON.parse(text) } as Response;
  }

  private route(a: Account, method: string, path: string, b: Record<string, unknown>): Reply {
    const ok = (body: unknown): Reply => ({ status: 200, body });
    const [, , second = '', third = '', fourth = ''] = path.split('?')[0].split('/');
    switch (`${method} /${second}${second === 'me' || third === 'pending' || third === 'options' || third === 'search' ? `/${third}` : ''}${fourth ? `/:id/${fourth}` : ''}`) {
      case 'GET /me/onboarding':
        return ok(this.onboarding(a));
      case 'PUT /me/onboarding': {
        const unknown = (b.loved_dish_ids as number[]).filter((id) => !DISHES[id]).sort((x, y) => x - y);
        if (unknown.length) return refuse(422, 'validation_error', `Not in the catalog: ${unknown.join(', ')}`);
        a.onboarding = {
          state: b.completed ? 'complete' : a.onboarding.state, limits: b.food_limits as FoodLimit[], loved: b.loved_dish_ids as number[],
        };
        return ok(this.onboarding(a));
      }
      case 'GET /me/meal-schedule':
        return ok({ meals: a.meals });
      case 'PUT /me/meal-schedule':
        a.meals = (b.meals as Plan[]).map((m) => ({ ...lunchPlan(), ...m, time_zone: b.time_zone as string }));
        return ok({ meals: a.meals });
      case 'GET /areas':
        return ok({ areas: [{ id: AREA, name: 'Downtown', group: 'San Mateo', dish_count: 4, place_count: 4, ready: true }] });
      case 'GET /onboarding':
      case 'GET /dishes/search':
        return ok({ dishes: Object.values(DISHES) });
      case 'POST /suggestion-options':
        return ok(this.options(a, b));
      case 'POST /suggestion-sessions':
        return this.open(a, b);
      case 'POST /suggestion-sessions/:id/price-raise': {
        const s = a.sessions.find((x) => x.id === third);
        if (!s) return refuse(404, 'not_found', 'Session not found');
        s.limit = b.price_limit_cents as number;
        this.refresh(a, s);
        return ok(this.session(a, s));
      }
      case 'POST /proposals/:id/responses':
        return this.respond(a, third, b);
      case 'GET /meals/pending':
        return ok(this.pending(a));
      case 'GET /meals':
        return ok([...a.journal].sort((x, y) => y.meal_window_key.localeCompare(x.meal_window_key)));
      case 'GET /meals/options':
        return ok({ dishes: [DISHES[12], DISHES[91]] });
      case 'POST /meals':
        return this.confirm(a, b);
      case 'POST /meals/:id/enjoyment': {
        const m = a.journal.find((x) => x.id === third);
        if (!m) return refuse(404, 'not_found', 'Meal not found');
        if (!m.enjoyment_answered) Object.assign(m, { enjoyment_answered: true, enjoyed: b.enjoyed });
        return ok(m);
      }
      case 'POST /meals/:id/corrections': {
        const m = a.journal.find((x) => x.id === third);
        if (!m) return refuse(404, 'not_found', 'Meal not found');
        if (!a.corrections.has(b.key as string)) {
          a.corrections.add(b.key as string);
          const p = this.find(a, m.proposal_id) as { p: Proposal; s: Session };
          Object.assign(m, this.meal(a, p.s, p.p, b), { id: m.id, corrected: true, enjoyment_answered: true, enjoyed: b.enjoyed });
        }
        return ok(m);
      }
      default:
        throw new Error(`The fake server has no ${method} ${path}`);
    }
  }

  private onboarding(a: Account) {
    const { state, limits, loved } = a.onboarding;
    return { state, food_limits: limits, loved_dishes: [...loved].sort((x, y) => x - y).map((id) => DISHES[id]) };
  }

  // --- Sessions

  private isGone = (p: Proposal) => this.offerings.find((o) => o.id === p.offering.id)?.gone === true;
  private openPick = (s: Session) => s.proposals.find((p) => !p.answer && !p.replaced) ?? null;
  private left = (s: Session) =>
    s.state === 'accepted' || s.state === 'skipped' ? 0 : MAX - s.proposals.filter((p) => p.answer).length;

  private fits(a: Account, s: Session | null, area: string, nearby: boolean): Offering[] {
    const limit = s?.limit ?? a.meals[0]?.price_limit_cents ?? null;
    const used = new Set(s?.proposals.map((p) => p.offering.dish));
    return this.offerings
      .filter((o) => !o.gone && !used.has(o.dish) && (o.area === area || (nearby && o.point)) && (limit === null || (o.cents ?? 0) <= limit))
      .sort((x, y) => y.score - x.score);
  }

  private options(a: Account, b: Record<string, unknown>) {
    const s = a.sessions.find((x) => x.key === b.meal_window_key) ?? null;
    const now = s && this.openPick(s);
    const closed = s !== null && (['accepted', 'skipped'].includes(s.state) || this.left(s) === 0);
    const none = closed || (now && !this.isGone(now) && s?.area === b.area && !b.after_another);
    return {
      session_id: s?.id ?? null,
      picks_left: s ? this.left(s) : MAX,
      options: none
        ? []
        : this.fits(a, s, b.area as string, b.nearby === true).map((o) => ({
            offering_id: o.id, place_id: `place-${o.id}`, place_name: o.place, area: o.area, dish_id: o.dish, dish_name: DISHES[o.dish].name,
            pick_kind: o.kind, score: o.score, place_point: o.point,
          })),
    };
  }

  /** The chosen offering when it is among the options, else the best of the area. */
  private pick(a: Account, s: Session, wanted?: unknown): Proposal | null {
    const o = this.fits(a, s, s.area, true).find((x) => x.id === wanted) ?? this.fits(a, s, s.area, false)[0];
    if (!o) return null;
    const p: Proposal = { id: `proposal-${(this.count += 1)}`, offering: o, answer: null, result: null, replaced: false };
    s.proposals.push(p);
    return p;
  }

  /** Takes back a pick that can no longer be eaten, and looks again when nothing was found. */
  private refresh(a: Account, s: Session, wanted?: unknown) {
    if (s.state === 'accepted' || s.state === 'skipped' || this.left(s) === 0) return;
    const now = this.openPick(s);
    if (now && !this.isGone(now)) return;
    if (now) now.replaced = true;
    s.state = this.pick(a, s, wanted) ? 'active' : s.proposals.some((p) => p.answer) ? 'exhausted' : 'no_candidates';
  }

  private open(a: Account, b: Record<string, unknown>): Reply {
    if (!a.meals.length) return refuse(422, 'validation_error', 'No lunch in the schedule');
    let s = a.sessions.find((x) => x.key === b.meal_window_key);
    if (!s) {
      s = { id: `session-${(this.count += 1)}`, key: b.meal_window_key as string, area: b.area as string, state: 'active', proposals: [], limit: null };
      a.sessions.push(s);
    } else if (s.area !== b.area && (s.state === 'active' || s.state === 'no_candidates')) {
      s.area = b.area as string;
      const now = this.openPick(s);
      if (now) now.replaced = true;
    }
    this.refresh(a, s, b.offering_id);
    return { status: 200, body: this.session(a, s) };
  }

  private session(a: Account, s: Session): ServerSession {
    const now = this.openPick(s);
    const closed = !now && this.left(s) > 0 && s.state !== 'accepted' && s.state !== 'skipped';
    const dearer = this.offerings.filter((o) => !o.gone && o.area === s.area && !s.proposals.some((p) => p.offering.dish === o.dish) && o.cents !== null);
    const least = Math.min(...dearer.map((o) => o.cents as number));
    return {
      id: s.id,
      meal_window_key: s.key,
      state: s.state,
      current_proposal: now && this.proposal(a, s, now),
      area: s.area,
      picks_left: this.left(s),
      nothing_fits: closed
        ? { blocked_by: this.blocked, price_raise: dearer.length ? { price_limit_cents: Math.ceil(least / 500) * 500, dish_count: dearer.length } : null }
        : null,
    };
  }

  private proposal(a: Account, s: Session, p: Proposal): ServerProposal {
    const { offering: o } = p;
    const { us_familiarity: _, ...dish } = DISHES[o.dish];
    const card: DishCard = {
      ...dish,
      menu_names: [dish.name],
      price_cents: o.cents,
      open_until: o.until,
      pick_kind: o.kind,
      is_new: !a.onboarding.loved.includes(o.dish) && !a.journal.some((m) => m.dish?.id === o.dish),
      like_dish: null,
      shared_ingredients: [],
    };
    return {
      id: p.id, place_id: `place-${o.id}`, place_name: o.place, kind_of_proposal: 'dish', dish: card, address: `1 ${o.place} St`,
      sequence_number: s.proposals.indexOf(p) + 1,
    };
  }

  private find(a: Account, id: string): { s: Session; p: Proposal } | null {
    for (const s of a.sessions) for (const p of s.proposals) if (p.id === id) return { s, p };
    return null;
  }

  private respond(a: Account, id: string, b: Record<string, unknown>): Reply {
    const found = this.find(a, id);
    if (!found) return refuse(404, 'not_found', 'Proposal not found');
    const { s, p } = found;
    const response = b.response as DishResponse;
    if (b.offering_id && response !== 'another') return refuse(422, 'validation_error', 'offering_id is only for another');
    if (p.answer) return p.answer === response ? { status: 200, body: p.result } : refuse(409, 'conflict', 'Already answered');
    if (p.replaced) return refuse(409, 'proposal_stale', 'Replaced');
    if (response === 'go' && this.isGone(p)) return refuse(409, 'proposal_stale', 'No longer available');
    p.answer = response;
    let next: Proposal | null = null;
    if (response === 'go') s.state = 'accepted';
    else if (response === 'not_today') s.state = 'skipped';
    else {
      next = this.left(s) > 0 ? this.pick(a, s, b.offering_id) : null;
      s.state = next ? 'active' : 'exhausted';
    }
    p.result = { response, session_state: s.state, next_proposal: next && this.proposal(a, s, next), no_candidates: response === 'another' && !next };
    return { status: 200, body: p.result };
  }

  // --- Meals

  private pending(a: Account): PendingMeal[] {
    return a.sessions.flatMap((s) =>
      s.proposals
        .filter((p) => p.answer === 'go' && !a.journal.some((m) => m.proposal_id === p.id))
        .map((p) => ({
          session_id: s.id, proposal_id: p.id, meal_window_key: s.key, place_id: `place-${p.offering.id}`, place_name: p.offering.place,
          dish: DISHES[p.offering.dish],
        })),
    );
  }

  private meal(a: Account, s: Session, p: Proposal, b: Record<string, unknown>): Omit<ServerMeal, 'id'> {
    const outcome = b.outcome as ServerMeal['outcome'];
    const dish =
      outcome === 'didnt_go' ? null : outcome === 'ate_pick' ? DISHES[p.offering.dish] : b.dish_id !== undefined ? DISHES[b.dish_id as number] : null;
    return {
      proposal_id: p.id, session_id: s.id, meal_window_key: s.key, place_id: `place-${p.offering.id}`, place_name: p.offering.place, outcome, dish,
      dish_name: outcome === 'didnt_go' ? null : (dish?.name ?? String(b.dish_name)), enjoyment_answered: false, enjoyed: null,
      is_new: dish !== null && !a.onboarding.loved.includes(dish.id) && !a.journal.some((m) => m.dish?.id === dish.id && m.proposal_id !== p.id),
      is_first_pick: s.proposals[0] === p, corrected: false, confirmed_at: `${s.key.slice(0, 10)}T20:00:00.000Z`,
    };
  }

  /** The first answer stays. */
  private confirm(a: Account, b: Record<string, unknown>): Reply {
    const found = this.find(a, b.proposal_id as string);
    if (!found || found.p.answer !== 'go') return refuse(404, 'not_found', 'Proposal not found');
    const before = a.journal.find((m) => m.proposal_id === found.p.id);
    if (before) return { status: 200, body: before };
    const meal = { id: `meal-${(this.count += 1)}`, ...this.meal(a, found.s, found.p, b) };
    a.journal.push(meal);
    return { status: 201, body: meal };
  }

  /** A lunch from before: its pick, Go, and no answer yet. */
  past(key: string, offeringId: string, user = 'user-a'): Proposal {
    const p: Proposal = {
      id: `proposal-${(this.count += 1)}`, offering: this.offerings.find((o) => o.id === offeringId) as Offering, answer: 'go', result: null, replaced: false,
    };
    this.account(user).sessions.push({ id: `session-${(this.count += 1)}`, key, area: AREA, state: 'accepted', proposals: [p], limit: null });
    return p;
  }
}

export function lunchPlan(more: Partial<Plan> = {}): Plan {
  return {
    meal_type: 'lunch', enabled: true, local_window_start: '12:15', local_window_end: '15:00', time_zone: 'America/Los_Angeles',
    active_days: [0, 1, 2, 3, 4, 5, 6], price_ceiling: null, price_limit_cents: 2500, notifications_enabled: true, version: 1,
    updated_at: '2026-01-01T00:00:00Z', ...more,
  } as Plan;
}
