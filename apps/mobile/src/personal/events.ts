/**
 * On-device personal history as an append-only event log (D037, D038 in
 * spirit, scoped to one phone).  Events are never edited or removed; state is
 * derived by folding them.  Every event has a deterministic ID, and appending
 * an ID that already exists is a no-op, so a double tap or a retried write
 * never creates a second record.
 */

import { localDate } from './mealWindow';
import { candidateKey } from './rank';

export type ResponseAction = 'go' | 'another' | 'not_today' | 'undo_not_today' | 'reset_passes';
export type HandoffMode = 'dine_in' | 'takeout' | 'delivery';
export type DeliveryApp = 'doordash' | 'ubereats' | 'grubhub';
export type MealOutcome = 'ate_pick' | 'ate_other' | 'didnt_go';

/** What the card showed when the user pressed Go; kept so the card never changes after Go. */
export interface PickSnapshot {
  dishId: number;
  dishName: string;
  restaurant: string;
  address: string;
  /** City of the area it was picked in; missing on picks saved before areas existed. */
  city?: string;
  website: string | null;
  price: string | null;
  why: string;
  isNew: boolean;
  /** Lunch time chosen, minutes after midnight. */
  minute: number;
}

interface BaseEvent {
  id: string;
  /** UTC ISO timestamp. */
  at: string;
  windowKey: string;
}

export interface ResponseEvent extends BaseEvent {
  type: 'response';
  action: ResponseAction;
  dishId: number | null;
  restaurant: string | null;
  /** Present for Go. */
  pick?: PickSnapshot;
}

export interface HandoffEvent extends BaseEvent {
  type: 'handoff';
  mode: HandoffMode;
  app?: DeliveryApp;
}

/** An answer the server does not have yet: on its way, or kept until it can be sent (D078).  Never set on the phone's own source. */
export type Unsent = 'sending' | 'kept';

export interface ConfirmEvent extends BaseEvent {
  type: 'confirm';
  /** While set, `isNew` and `firstPick` are not known, and false. */
  unsent?: Unsent;
  outcome: MealOutcome;
  /** Catalog dish eaten, when known; null for a typed name not in the data or "didn't go". */
  dishId: number | null;
  dishName: string | null;
  restaurant: string;
  /** True when the dish eaten was personally new at the time of confirmation. */
  isNew: boolean;
  /** True when the dish eaten was the first dish suggested for this meal (D044). */
  firstPick: boolean;
}

export interface EnjoyEvent extends BaseEvent {
  type: 'enjoy';
  unsent?: Unsent;
  /** null = skipped the question. */
  enjoyed: boolean | null;
}

/**
 * A dish enjoyed at lunch was taken off the loved dishes (D073).  It corrects what the
 * earlier answers mean for taste; the answers themselves, and the journal, stay.
 * Enjoying the dish again later puts it back.
 */
export interface UnloveEvent extends BaseEvent {
  type: 'unlove';
  /** `windowKey` is the newest lunch it was enjoyed at. */
  dishId: number;
}

export type NoshEvent = ResponseEvent | HandoffEvent | ConfirmEvent | EnjoyEvent | UnloveEvent;

// ---------------------------------------------------------------------------
// Deterministic IDs
// ---------------------------------------------------------------------------

export const eventIds = {
  go: (wk: string) => `${wk}:go`,
  /** `seq` is the session's toggleSeq, so a pass after "show passed dishes again" is new. */
  another: (wk: string, seq: number, dishId: number, restaurant: string) =>
    `${wk}:another:${seq}:${dishId}@${restaurant}`,
  /** `seq` is how many not-today/undo/reset responses this window already has. */
  toggle: (wk: string, action: ResponseAction, seq: number) => `${wk}:${action}:${seq}`,
  handoff: (wk: string, mode: HandoffMode, app?: DeliveryApp) =>
    `${wk}:handoff:${mode}${app ? `:${app}` : ''}`,
  confirm: (wk: string) => `${wk}:confirm`,
  enjoy: (wk: string) => `${wk}:enjoy`,
  unlove: (wk: string, dishId: number) => `${wk}:unlove:${dishId}`,
};

// ---------------------------------------------------------------------------
// Derived state
// ---------------------------------------------------------------------------

export interface MealSession {
  windowKey: string;
  state: 'pick' | 'go' | 'skipped';
  skip: string[];
  penalties: Record<string, number>;
  /** Number of not-today / undo / reset responses, for their deterministic IDs. */
  toggleSeq: number;
  /** Whether any Another was pressed before Go (the Go pick was not the first). */
  anotherCount: number;
  go: PickSnapshot | null;
  handoffs: HandoffEvent[];
  confirm: ConfirmEvent | null;
  enjoy: EnjoyEvent | null;
}

/** An answer to this lunch waits on the phone, which the screens then say. */
export const isKept = ({ confirm, enjoy }: Pick<MealSession, 'confirm' | 'enjoy'>): boolean => confirm?.unsent === 'kept' || enjoy?.unsent === 'kept';

export function sessionFor(events: readonly NoshEvent[], windowKey: string): MealSession {
  const s: MealSession = {
    windowKey,
    state: 'pick',
    skip: [],
    penalties: {},
    toggleSeq: 0,
    anotherCount: 0,
    go: null,
    handoffs: [],
    confirm: null,
    enjoy: null,
  };
  for (const e of events) {
    if (e.windowKey !== windowKey) continue;
    if (e.type === 'response') {
      if (e.action !== 'go' && e.action !== 'another') s.toggleSeq += 1;
      if (s.state === 'go') continue; // Go is final for the window (D037).
      switch (e.action) {
        case 'go':
          if (e.pick) {
            s.state = 'go';
            s.go = e.pick;
          }
          break;
        case 'another':
          if (e.dishId !== null && e.restaurant !== null) {
            s.skip.push(candidateKey(e.dishId, e.restaurant));
            s.penalties[e.restaurant] = (s.penalties[e.restaurant] ?? 0) + 1;
            s.anotherCount += 1;
          }
          break;
        case 'not_today':
          s.state = 'skipped';
          break;
        case 'undo_not_today':
          if (s.state === 'skipped') s.state = 'pick';
          break;
        case 'reset_passes':
          s.skip = [];
          s.penalties = {};
          break;
      }
    } else if (e.type === 'handoff') {
      s.handoffs.push(e);
    } else if (e.type === 'confirm') {
      s.confirm ??= e;
    } else if (e.type === 'enjoy') {
      s.enjoy ??= e;
    }
  }
  return s;
}

/**
 * Whether the after-lunch questions may be asked and answered (D073): from the start of
 * the lunch's own day, whatever time was chosen, and on any later day.  Both are local
 * dates, "YYYY-MM-DD", so no time of day, time zone or clock change comes into it.
 */
export const canAnswer = (windowKey: string, now: Date): boolean => windowKey.split('#')[0] <= localDate(now);

/** An answer about a lunch on a later day.  Answers are final, so it is refused, not saved. */
export class LunchNotYetError extends Error {
  constructor() {
    super('This lunch has not come yet.');
    this.name = 'LunchNotYetError';
  }
}

/** Earlier windows where the user pressed Go and has not yet confirmed, newest first. */
export function pendingConfirmations(
  events: readonly NoshEvent[],
  currentWindowKey: string,
  now: Date,
): MealSession[] {
  const keys = new Set<string>();
  for (const e of events) {
    if (e.type === 'response' && e.action === 'go' && e.windowKey !== currentWindowKey) {
      keys.add(e.windowKey);
    }
  }
  return [...keys]
    .map((k) => sessionFor(events, k))
    .filter((s) => s.state === 'go' && !s.confirm && canAnswer(s.windowKey, now))
    .sort((a, b) => b.windowKey.localeCompare(a.windowKey));
}

export interface JournalEntry {
  windowKey: string;
  at: string;
  dishId: number | null;
  dishName: string;
  restaurant: string;
  outcome: Exclude<MealOutcome, 'didnt_go'>;
  isNew: boolean;
  enjoyed: boolean | null;
  /** True when an answer to it waits on the phone (D078). */
  kept?: true;
}

export interface RestaurantVisit {
  restaurant: string;
  visits: number;
  lastAt: string;
}

export function journal(events: readonly NoshEvent[]): JournalEntry[] {
  const enjoy = new Map<string, EnjoyEvent>();
  for (const e of events) if (e.type === 'enjoy' && !enjoy.has(e.windowKey)) enjoy.set(e.windowKey, e);
  const seen = new Set<string>();
  const out: JournalEntry[] = [];
  for (const e of events) {
    if (e.type !== 'confirm' || seen.has(e.windowKey)) continue;
    seen.add(e.windowKey);
    if (e.outcome === 'didnt_go' || !e.dishName) continue;
    out.push({
      windowKey: e.windowKey,
      at: e.at,
      dishId: e.dishId,
      dishName: e.dishName,
      restaurant: e.restaurant,
      outcome: e.outcome,
      isNew: e.isNew,
      enjoyed: enjoy.get(e.windowKey)?.enjoyed ?? null,
      ...(isKept({ confirm: e, enjoy: enjoy.get(e.windowKey) ?? null }) && { kept: true }),
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.windowKey.localeCompare(a.windowKey));
}

export function restaurantVisits(events: readonly NoshEvent[]): RestaurantVisit[] {
  const map = new Map<string, RestaurantVisit>();
  for (const j of journal(events)) {
    const v = map.get(j.restaurant);
    if (v) {
      v.visits += 1;
      if (j.at > v.lastAt) v.lastAt = j.at;
    } else {
      map.set(j.restaurant, { restaurant: j.restaurant, visits: 1, lastAt: j.at });
    }
  }
  return [...map.values()].sort(
    (a, b) => b.visits - a.visits || b.lastAt.localeCompare(a.lastAt) || a.restaurant.localeCompare(b.restaurant),
  );
}

/** Lunches with an enjoyed dish that still counts as loved, oldest first. */
function enjoyedLunches(events: readonly NoshEvent[]): (JournalEntry & { dishId: number })[] {
  const enjoyedAt = new Map<string, number>();
  const removedAt = new Map<number, number>();
  events.forEach((e, i) => {
    if (e.type === 'enjoy' && !enjoyedAt.has(e.windowKey)) enjoyedAt.set(e.windowKey, i);
    if (e.type === 'unlove') removedAt.set(e.dishId, i);
  });
  return journal(events)
    .reverse()
    .flatMap((j) => {
      const { dishId } = j;
      if (dishId === null || j.enjoyed !== true) return [];
      return (enjoyedAt.get(j.windowKey) ?? -1) > (removedAt.get(dishId) ?? -1) ? [{ ...j, dishId }] : [];
    });
}

export interface LovedDish {
  id: number;
  /** As it was logged, for a dish no longer in the data; null for a pinned one. */
  name: string | null;
  pinned: boolean;
}

/** Dishes the user loves: the pinned ones, then those enjoyed at lunch and not taken off since. */
export function lovedDishes(seeds: readonly number[], events: readonly NoshEvent[]): LovedDish[] {
  const out = new Map<number, LovedDish>();
  for (const id of seeds) out.set(id, { id, name: null, pinned: true });
  for (const { dishId: id, dishName: name } of enjoyedLunches(events)) if (!out.has(id)) out.set(id, { id, name, pinned: false });
  return [...out.values()];
}

/** What to append to take a dish off the loved ones; null when no lunch put it there. */
export function unloveDraft(events: readonly NoshEvent[], dishId: number): EventDraft | null {
  const lunches = enjoyedLunches(events).filter((j) => j.dishId === dishId);
  if (!lunches.length) return null;
  const { windowKey } = lunches[lunches.length - 1];
  return { id: eventIds.unlove(windowKey, dishId), type: 'unlove', windowKey, dishId };
}

/**
 * Ranking inputs from history: enjoyed dishes join the taste seeds (after the
 * seeds, in the order they were enjoyed); every dish eaten counts as tried.
 * "Not enjoyed" only marks the dish as tried: what a dislike should teach the
 * ranking is open question 9.
 */
export function tasteInputs(
  seeds: readonly number[],
  events: readonly NoshEvent[],
): { liked: number[]; tried: number[] } {
  const entries = journal(events).slice().reverse(); // oldest first
  const liked = lovedDishes(seeds, events).map((d) => d.id);
  const tried = [...new Set(entries.filter((j) => j.dishId !== null).map((j) => j.dishId as number))];
  return { liked, tried };
}

export function normalizeDishName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Personally new: not a taste seed and never eaten before (by ID, or by name for typed dishes). */
export function isPersonallyNew(
  events: readonly NoshEvent[],
  seeds: readonly number[],
  dishId: number | null,
  dishName: string,
): boolean {
  if (dishId !== null && seeds.includes(dishId)) return false;
  const name = normalizeDishName(dishName);
  return !journal(events).some(
    (j) => (dishId !== null && j.dishId === dishId) || normalizeDishName(j.dishName) === name,
  );
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

/** The subset of AsyncStorage the store needs; an in-memory version is used in tests. */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const EVENTS_KEY = 'nosh.personal.events.v1';

export type EventDraft = NoshEvent extends infer E
  ? E extends NoshEvent
    ? Omit<E, 'at'> & { at?: string }
    : never
  : never;

export interface ConfirmInput {
  windowKey: string;
  outcome: MealOutcome;
  dishId: number | null;
  dishName: string | null;
  restaurant: string;
  /** Dish ID of the Go pick, to record whether the first pick was eaten. */
  pickDishId: number | null;
  /** Whether the Go pick was the first suggestion (no Another before Go). */
  pickWasFirst: boolean;
}

/**
 * Serialised, idempotent, append-only event store.  All writes run one after
 * another (a per-device lock), so a check-then-append never races.
 */
export class EventStore {
  private events: NoshEvent[] | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: KeyValueStorage,
    private readonly key: string = EVENTS_KEY,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async ensureLoaded(): Promise<NoshEvent[]> {
    if (this.events) return this.events;
    const raw = await this.storage.getItem(this.key);
    let parsed: unknown = [];
    try {
      parsed = raw ? JSON.parse(raw) : [];
    } catch {
      parsed = [];
    }
    this.events = Array.isArray(parsed) ? (parsed as NoshEvent[]) : [];
    return this.events;
  }

  load(): Promise<NoshEvent[]> {
    return this.run(async () => [...(await this.ensureLoaded())]);
  }

  private async appendLocked(draft: EventDraft): Promise<{ added: boolean; events: NoshEvent[] }> {
    const events = await this.ensureLoaded();
    if (events.some((e) => e.id === draft.id)) return { added: false, events: [...events] };
    const isAnswer = draft.type === 'confirm' || draft.type === 'enjoy';
    if (isAnswer && !canAnswer(draft.windowKey, this.clock())) throw new LunchNotYetError();
    const event = { ...draft, at: draft.at ?? this.clock().toISOString() } as NoshEvent;
    const next = [...events, event];
    await this.storage.setItem(this.key, JSON.stringify(next));
    this.events = next; // only after a successful write
    return { added: true, events: [...next] };
  }

  append(draft: EventDraft): Promise<{ added: boolean; events: NoshEvent[] }> {
    return this.run(() => this.appendLocked(draft));
  }

  /** Confirm a meal once per window; novelty is checked inside the same lock. */
  confirmMeal(
    input: ConfirmInput,
    seeds: readonly number[],
  ): Promise<{ added: boolean; events: NoshEvent[]; confirm: ConfirmEvent }> {
    return this.run(async () => {
      const events = await this.ensureLoaded();
      const id = eventIds.confirm(input.windowKey);
      const existing = events.find((e): e is ConfirmEvent => e.type === 'confirm' && e.id === id);
      if (existing) return { added: false, events: [...events], confirm: existing };
      const ate = input.outcome !== 'didnt_go';
      const name = ate ? input.dishName : null;
      const draft: EventDraft = {
        id,
        type: 'confirm',
        windowKey: input.windowKey,
        outcome: input.outcome,
        dishId: ate ? input.dishId : null,
        dishName: name,
        restaurant: input.restaurant,
        isNew: ate && !!name && isPersonallyNew(events, seeds, input.dishId, name),
        firstPick:
          ate && input.pickWasFirst && input.dishId !== null && input.dishId === input.pickDishId,
      };
      const result = await this.appendLocked(draft);
      const confirm = result.events.find((e): e is ConfirmEvent => e.id === id) as ConfirmEvent;
      return { ...result, confirm };
    });
  }

  /** Erase everything on this phone (Settings). */
  clear(): Promise<void> {
    return this.run(async () => {
      await this.storage.removeItem(this.key);
      this.events = [];
    });
  }
}

export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: async (k) => (k in data ? data[k] : null),
    setItem: async (k, v) => {
      data[k] = v;
    },
    removeItem: async (k) => {
      delete data[k];
    },
  };
}
