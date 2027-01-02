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
/** Around no other area here. */
export const FAR_AREA = 'sonoma';
const AROUND: Record<string, string[]> = { [AREA]: [NEXT_AREA], [NEXT_AREA]: [AREA] };
const reach = (area: string) => [area, ...(AROUND[area] ?? [])];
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
  /** The system took it back. */
  replaced: boolean;
  /** Made before the day of its lunch. */
  early: boolean;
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
const dayNow = () => new Date().toLocaleDateString('en-CA');
const PRICE_STEPS = [1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000];
const isFinal = (s: Session) => s.state === 'accepted' || s.state === 'skipped';

export class FakeServer {
  offerings = OFFERINGS();
  offline = false;
  /** Every answer takes this long. */
  delay = 0;
  faults: Fault[] = [];
  /** Tokens that no longer work. */
  expired = new Set<string>();
  blocked: Blocker[] = ['price', 'hours'];
  areas = [AREA];
  /** Other names of dishes, in small letters. */
  aliases: Record<string, number> = {};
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
      case 'DELETE /me/product-data':
        Object.assign(a, { onboarding: { state: 'pending', limits: [], loved: [] }, meals: [], sessions: [], journal: [], corrections: new Set() });
        return { status: 204, body: null };
      case 'DELETE /me/account':
        this.accounts = {};
        return { status: 204, body: null };
      case 'GET /areas':
        return ok({ areas: [...this.areas, 'sausalito'].map((id) => ({ id, name: id, group: 'x', dish_count: 4, place_count: 4, ready: this.areas.includes(id) })) });
      case 'GET /onboarding':
        return ok({ dishes: Object.values(DISHES) });
      case 'GET /dishes/search': {
        const q = (new URLSearchParams(path.split('?')[1]).get('q') ?? '').toLowerCase();
        return ok({ dishes: Object.values(DISHES).filter((d) => d.name.toLowerCase().includes(q)) });
      }
      case 'POST /suggestion-options':
        return this.options(a, b);
      case 'POST /suggestion-sessions':
        return this.open(a, b);
      case 'POST /suggestion-sessions/:id/price-raise': {
        const s = a.sessions.find((x) => x.id === third);
        if (!s) return refuse(404, 'not_found', 'Session not found');
        const cents = b.price_limit_cents as number;
        if (s.limit !== cents) {
          const limit = this.limit(a, s);
          if (this.left(s) === 0) return refuse(422, 'invalid_state_transition', 'This session has no more dish picks');
          if (limit === null || cents <= limit) return refuse(422, 'validation_error', 'Must be higher than the limit in force');
          s.limit = cents;
          this.refresh(a, s, b.offering_id);
        }
        return ok(this.session(a, s));
      }
      case 'POST /proposals/:id/responses':
        return this.respond(a, third, b);
      case 'GET /meals/pending':
        return ok(this.pending(a));
      case 'GET /meals': {
        const query = new URLSearchParams(path.split('?')[1]);
        const all = [...a.journal].sort((x, y) => y.meal_window_key.localeCompare(x.meal_window_key));
        const from = all.findIndex((m) => m.id === query.get('cursor')) + 1;
        return ok(all.slice(from, from + Number(query.get('limit') ?? 20)));
      }
      case 'GET /meals/options':
        return ok({ dishes: [DISHES[12], DISHES[91]] });
      case 'POST /meals':
        return this.confirm(a, b);
      case 'POST /meals/:id/enjoyment': {
        const m = a.journal.find((x) => x.id === third);
        if (!m) return refuse(404, 'not_found', 'Meal not found');
        if (m.outcome === 'didnt_go') return refuse(422, 'invalid_state_transition', 'Nothing was eaten at this meal');
        if (!m.enjoyment_answered) Object.assign(m, { enjoyment_answered: true, enjoyed: b.enjoyed });
        return ok(m);
      }
      case 'POST /meals/:id/corrections': {
        const m = a.journal.find((x) => x.id === third);
        if (!m) return refuse(404, 'not_found', 'Meal not found');
        if (!a.corrections.has(b.key as string)) {
          a.corrections.add(b.key as string);
          const p = this.find(a, m.proposal_id) as { p: Proposal; s: Session };
          Object.assign(m, this.meal(a, p.s, p.p, b), {
            id: m.id, corrected: true, confirmed_at: m.confirmed_at, enjoyment_answered: b.outcome !== 'didnt_go', enjoyed: b.enjoyed,
          });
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

  private lunch = (a: Account) => a.meals.find((m) => m.meal_type === 'lunch' && m.enabled) ?? null;
  /** null: any price.  Only the session's own raise can go over the schedule's. */
  private limit(a: Account, s: Session | null): number | null {
    const usual = this.lunch(a)?.price_limit_cents ?? null;
    return usual === null ? null : Math.max(usual, s?.limit ?? 0);
  }
  private affords = (o: Offering, limit: number | null) => limit === null || (o.cents !== null && o.cents <= limit);
  /** Withdrawn, over the price limit now, or neither in the area nor in one around it. */
  private isGone = (a: Account, s: Session, p: Proposal, area = s.area) =>
    this.offerings.find((o) => o.id === p.offering.id)?.gone === true || !this.affords(p.offering, this.limit(a, s)) || !reach(area).includes(p.offering.area);
  private openPick = (s: Session) => s.proposals.find((p) => !p.answer && !p.replaced) ?? null;
  private left = (s: Session) =>
    isFinal(s) ? 0 : MAX - s.proposals.filter((p) => p.answer).length;

  /** An open pick from before the day may give way on the day, until something is answered. */
  private swappable = (s: Session, repick: unknown) =>
    repick === true && s.key.slice(0, 10) === dayNow() && this.left(s) === MAX && this.openPick(s)?.early === true ? this.openPick(s) : null;

  private fits(a: Account, s: Session | null, area: string, nearby: boolean, raised?: number, not?: Proposal | null): Offering[] {
    const limit = raised ?? this.limit(a, s);
    const used = new Set(s?.proposals.filter((p) => p !== not).map((p) => p.offering.dish));
    return this.offerings
      .filter((o) => !o.gone && !used.has(o.dish) && (o.area === area || (nearby && o.point && reach(area).includes(o.area))) && this.affords(o, limit))
      .sort((x, y) => y.score - x.score);
  }

  /** What opening, moving and listing options refuse alike. */
  private refusal(a: Account, s: Session | null, area: unknown): Reply | null {
    if (!s && !this.lunch(a)) return refuse(422, 'validation_error', 'lunch is not enabled in your meal schedule');
    if (s && (isFinal(s) || s.area === area)) return null;
    return this.offerings.some((o) => o.area === area) ? null : refuse(422, 'validation_error', `'${String(area)}' is not a pilot area`);
  }

  private options(a: Account, b: Record<string, unknown>): Reply {
    const s = a.sessions.find((x) => x.key === b.meal_window_key) ?? null;
    if (b.after_another && b.repick) return refuse(422, 'validation_error', 'Send either after_another or repick');
    const refused = this.refusal(a, s, b.area);
    if (refused) return refused;
    const swap = s && this.swappable(s, b.repick);
    const now = swap ? null : s && this.openPick(s);
    const closed = !this.lunch(a) || (s !== null && this.left(s) === 0);
    const none = closed || (s && now && !this.isGone(a, s, now, b.area as string) && !b.after_another);
    const body = {
      session_id: s?.id ?? null,
      picks_left: s ? this.left(s) : MAX,
      options: none
        ? []
        : this.fits(a, s, b.area as string, b.nearby === true, b.price_limit_cents as number | undefined, swap).map((o) => ({
            offering_id: o.id, place_id: `place-${o.id}`, place_name: o.place, area: o.area, dish_id: o.dish, dish_name: DISHES[o.dish].name,
            pick_kind: o.kind, score: o.score, place_point: o.point,
          })),
    };
    return { status: 200, body };
  }

  /** The chosen offering when it is among the options, else the best of the area. */
  private pick(a: Account, s: Session, wanted?: unknown): Proposal | null {
    const o = this.fits(a, s, s.area, true).find((x) => x.id === wanted) ?? this.fits(a, s, s.area, false)[0];
    if (!o) return null;
    const p: Proposal = { id: `proposal-${(this.count += 1)}`, offering: o, answer: null, replaced: false, early: s.key.slice(0, 10) > dayNow() };
    s.proposals.push(p);
    return p;
  }

  /** Takes back a pick that can no longer be eaten, and looks again when nothing was found. */
  private refresh(a: Account, s: Session, wanted?: unknown) {
    if (!this.lunch(a) || this.left(s) === 0) return;
    const now = this.openPick(s);
    if (now && !this.isGone(a, s, now)) return;
    if (now) now.replaced = true;
    s.state = this.pick(a, s, wanted) ? 'active' : s.proposals.some((p) => p.answer) ? 'exhausted' : 'no_candidates';
  }

  private open(a: Account, b: Record<string, unknown>): Reply {
    let s = a.sessions.find((x) => x.key === b.meal_window_key) ?? null;
    const refused = this.refusal(a, s, b.area);
    if (refused) return refused;
    if (!s) {
      s = { id: `session-${(this.count += 1)}`, key: b.meal_window_key as string, area: b.area as string, state: 'active', proposals: [], limit: null };
      a.sessions.push(s);
    } else if (!isFinal(s) && this.lunch(a)) s.area = b.area as string;
    const old = this.swappable(s, b.repick);
    if (old && this.fits(a, s, s.area, true, undefined, old).some((o) => o.id === b.offering_id)) old.replaced = true;
    this.refresh(a, s, b.offering_id);
    return { status: 201, body: this.session(a, s) };
  }

  private session(a: Account, s: Session): ServerSession {
    const now = this.openPick(s);
    const closed = !now && this.left(s) > 0;
    const dearer = this.offerings.filter((o) => !o.gone && o.area === s.area && !s.proposals.some((p) => p.offering.dish === o.dish) && o.cents !== null);
    const least = Math.min(...dearer.map((o) => o.cents as number));
    const raise = PRICE_STEPS.find((step) => step >= least) ?? 8000;
    return {
      id: s.id,
      meal_window_key: s.key,
      state: s.state,
      current_proposal: now && this.proposal(a, s, now),
      area: s.area,
      picks_left: this.left(s),
      nothing_fits: closed
        ? { blocked_by: this.blocked, price_raise: dearer.length ? { price_limit_cents: raise, dish_count: dearer.filter((o) => this.affords(o, raise)).length } : null }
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
    if (p.answer) {
      if (p.answer !== response) return refuse(409, 'conflict', 'Already answered');
      // A repeated Another gives what is open now, not what it gave then.
      return this.answered(a, s, response);
    }
    if (p.replaced) return refuse(409, 'proposal_stale', 'Replaced');
    if (response === 'go' && this.isGone(a, s, p)) return refuse(409, 'proposal_stale', 'No longer available');
    p.answer = response;
    if (response === 'go') s.state = 'accepted';
    else if (response === 'not_today') s.state = 'skipped';
    else s.state = this.lunch(a) && this.left(s) > 0 && this.pick(a, s, b.offering_id) ? 'active' : 'exhausted';
    return this.answered(a, s, response);
  }

  private answered(a: Account, s: Session, response: DishResponse): Reply {
    const state: SessionState = response === 'go' ? 'accepted' : response === 'not_today' ? 'skipped' : s.state;
    const next = state === 'active' ? this.openPick(s) : null;
    const body: DishResponseResult = { response, session_state: state, next_proposal: next && this.proposal(a, s, next), no_candidates: state === 'exhausted' };
    return { status: 201, body };
  }

  // --- Meals

  private pending(a: Account): PendingMeal[] {
    return a.sessions.flatMap((s) =>
      s.proposals
        .filter((p) => p.answer === 'go' && !a.journal.some((m) => m.proposal_id === p.id))
        .map((p) => ({
          session_id: s.id, proposal_id: p.id, meal_window_key: s.key, place_id: `place-${p.offering.id}`, place_name: p.offering.place,
          address: `1 ${p.offering.place} St`, dish: DISHES[p.offering.dish],
        })),
    );
  }

  private meal(a: Account, s: Session, p: Proposal, b: Record<string, unknown>): Omit<ServerMeal, 'id'> {
    const words = String(b.dish_name).toLowerCase();
    const named = Object.values(DISHES).find((d) => d.name.toLowerCase() === words) ?? DISHES[this.aliases[words]] ?? null;
    const picked = DISHES[p.offering.dish];
    const dish = b.outcome === 'didnt_go' ? null : b.outcome === 'ate_pick' ? picked : b.dish_id !== undefined ? DISHES[b.dish_id as number] : named;
    // Another dish that turns out to be the pick counts as the pick.
    const outcome = dish === picked ? 'ate_pick' : (b.outcome as ServerMeal['outcome']);
    const answeredBefore = s.proposals.slice(0, s.proposals.indexOf(p)).some((x) => x.answer);
    return {
      proposal_id: p.id, session_id: s.id, meal_window_key: s.key, place_id: `place-${p.offering.id}`, place_name: p.offering.place, outcome, dish,
      dish_name: outcome === 'didnt_go' ? null : (dish?.name ?? String(b.dish_name)), enjoyment_answered: false, enjoyed: null,
      is_new: dish !== null && !a.onboarding.loved.includes(dish.id) && !a.journal.some((m) => m.dish?.id === dish.id && m.proposal_id !== p.id),
      is_first_pick: outcome === 'ate_pick' && !answeredBefore, corrected: false, confirmed_at: `${s.key.slice(0, 10)}T20:00:00.000Z`,
    };
  }

  /** The first answer stays. */
  private confirm(a: Account, b: Record<string, unknown>): Reply {
    const found = this.find(a, b.proposal_id as string);
    if (!found) return refuse(404, 'not_found', 'Proposal not found');
    if (found.p.answer !== 'go') return refuse(422, 'proposal_not_accepted', 'This suggestion was not accepted with Go');
    const before = a.journal.find((m) => m.proposal_id === found.p.id);
    if (before) return { status: 200, body: before };
    const meal = { id: `meal-${(this.count += 1)}`, ...this.meal(a, found.s, found.p, b) };
    a.journal.push(meal);
    return { status: 201, body: meal };
  }

  /** A lunch from before: its pick, Go, and no answer yet. */
  past(key: string, offeringId: string, user = 'user-a'): Proposal {
    const p: Proposal = {
      id: `proposal-${(this.count += 1)}`, offering: this.offerings.find((o) => o.id === offeringId) as Offering, answer: 'go', replaced: false, early: false,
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
