/**
 * Which dishes the user was shown at lunches in the past week, so the ranking
 * can rest them (D055).  Pure; callers pass everything in.
 *
 * A dish counts as shown for a lunch window when its ticket was on screen, when
 * the lunch reminder named it, or when the user answered it (Go or Another).
 * A dish the user ate at a lunch counts too, even when Nosh never showed it.
 * Only earlier windows count: the lunch being ranked never rests its own
 * picks, so the pick stays put while the app is open and "See the three again"
 * shows the same three.
 */

import type { NoshEvent } from './events';
import type { AnnouncedPicks } from './reminder';

/** A dish rests for lunches up to this many days after one that showed it. */
export const RECENT_DAYS = 7;

/** Storage key for the picks whose ticket was shown, by lunch window. */
export const SHOWN_KEY = 'nosh.personal.shown.v1';

/** windowKey → candidateKeys ("dishId@restaurant") whose ticket was on screen for that lunch, in order. */
export type ShownPicks = Record<string, string[]>;

export function parseShown(raw: string | null): ShownPicks {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: ShownPicks = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (Array.isArray(x)) out[k] = x.filter((n): n is string => typeof n === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

/** Storage key for `EarlyPicks`. */
export const EARLY_KEY = 'nosh.personal.early.v1';

/**
 * Picks on screen only before the day of their lunch, while following the phone
 * (D070).  They were chosen without distances, so on the day itself a place
 * closer by may still take their turn.  One lunch at a time.
 */
export interface EarlyPicks {
  windowKey: string;
  picks: string[];
}
export const NOT_EARLY: EarlyPicks = { windowKey: '', picks: [] };

export function parseEarly(raw: string | null): EarlyPicks {
  if (!raw) return NOT_EARLY;
  try {
    const v = JSON.parse(raw) as Partial<EarlyPicks> | null;
    if (typeof v?.windowKey !== 'string' || !Array.isArray(v.picks)) return NOT_EARLY;
    return { windowKey: v.windowKey, picks: v.picks.filter((n) => typeof n === 'string') };
  } catch {
    return NOT_EARLY;
  }
}

export const earlyFor = (early: EarlyPicks, windowKey: string): string[] => (early.windowKey === windowKey ? early.picks : []);

/** The early picks after this one was on screen: `ahead` says that its lunch was still on another day. */
export function markEarly(early: EarlyPicks, shown: ShownPicks, windowKey: string, pick: string, ahead: boolean): EarlyPicks {
  const picks = earlyFor(early, windowKey);
  if (!ahead) return picks.includes(pick) ? { windowKey, picks: picks.filter((p) => p !== pick) } : early;
  return shown[windowKey]?.includes(pick) ? early : { windowKey, picks: [...picks, pick] };
}

/** "See the three again" on the day itself: the passed picks come back as they were, so they are early no longer and lead in their old order.  Null when none was early. */
export function bringBack(shown: ShownPicks, early: EarlyPicks, windowKey: string, passed: readonly string[]): { shown: ShownPicks; early: EarlyPicks } | null {
  const picks = earlyFor(early, windowKey);
  if (!picks.some((p) => passed.includes(p))) return null;
  return {
    shown: { ...shown, [windowKey]: [...passed, ...(shown[windowKey] ?? []).filter((p) => !passed.includes(p))] },
    early: { windowKey, picks: picks.filter((p) => !passed.includes(p)) },
  };
}

/** With the early picks of this lunch last: a pick shown on the day itself leads them, in the reminder too. */
export const earlyLast = (shown: ShownPicks, early: EarlyPicks, windowKey: string): ShownPicks =>
  putLast(shown, windowKey, earlyFor(early, windowKey));

/** With these picks after the others of this lunch.  The same object when they already are. */
export function putLast(shown: ShownPicks, windowKey: string, last: readonly string[]): ShownPicks {
  const picks = shown[windowKey] ?? [];
  const next = [...picks.filter((p) => !last.includes(p)), ...picks.filter((p) => last.includes(p))];
  return next.every((p, i) => p === picks[i]) ? shown : { ...shown, [windowKey]: next };
}

/** Whole calendar days from window `a` to window `b` ("YYYY-MM-DD#lunch"); UTC, so no daylight-saving slips. */
export function daysBetween(a: string, b: string): number {
  const day = (k: string) => {
    const [y, m, d] = k.split('#')[0].split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  return day(b) - day(a);
}

/** Add a pick to its window and drop windows too old to matter.  The same object when nothing is new. */
export function addShown(prev: ShownPicks, windowKey: string, pick: string): ShownPicks {
  if (prev[windowKey]?.includes(pick)) return prev;
  const out: ShownPicks = {};
  for (const [k, v] of Object.entries(prev)) if (daysBetween(k, windowKey) <= RECENT_DAYS) out[k] = v;
  out[windowKey] = [...(out[windowKey] ?? []), pick];
  return out;
}

const dishOf = (pick: string) => Number(pick.split('@')[0]);

export interface RecentInput {
  shown: ShownPicks;
  announced: AnnouncedPicks;
  events: readonly NoshEvent[];
}

/** Dishes shown or eaten for a lunch 1 to RECENT_DAYS days before `windowKey`. */
export function recentDishes(windowKey: string, { shown, announced, events }: RecentInput): number[] {
  const out = new Set<number>();
  const inRange = (k: string) => {
    const n = daysBetween(k, windowKey);
    return n >= 1 && n <= RECENT_DAYS;
  };
  for (const [k, picks] of Object.entries(shown)) if (inRange(k)) picks.forEach((p) => out.add(dishOf(p)));
  for (const [k, pick] of Object.entries(announced)) if (inRange(k)) out.add(dishOf(pick));
  for (const e of events) {
    if ((e.type === 'response' || e.type === 'confirm') && e.dishId !== null && inRange(e.windowKey)) out.add(e.dishId);
  }
  return [...out];
}

/** A dish at an earlier lunch: on screen, named by a reminder, answered or eaten. */
export interface PastPick {
  /** Lunch days before the lunch being ranked: 1 for the last one. */
  ago: number;
  dishId: number;
  /** Set when lunch was meant to be, or was, at this restaurant: the first pick, the one the reminder named, Go, and what was eaten. */
  restaurant: string | null;
}

/** How far back `pastPicks` looks, in lunch days. */
export const PAST_LUNCHES = 5;

/**
 * Lunch days from window `a` to a later window `b`.  Weekends hardly count, because
 * lunches are mostly on weekdays: from Friday to Monday is one, as is any next day.
 */
export function lunchesApart(a: string, b: string): number {
  const [y, m, d] = a.split('#')[0].split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const days = daysBetween(a, b);
  if (days <= 0) return days;
  let weekdays = Math.floor(days / 7) * 5;
  for (let i = 1; i <= days % 7; i += 1) if ((first + i) % 7 !== 0 && (first + i) % 7 !== 6) weekdays += 1;
  return Math.max(1, weekdays);
}

/**
 * The last lunches before `windowKey`, for the rests of `variety.ts`, and how many lunches Nosh was used for before it.
 * Shown and named picks count for RECENT_DAYS, as they are kept no longer: dropping an older one
 * when today's pick is saved must not change today's other picks.
 */
export function pastPicks(windowKey: string, { shown, announced, events }: RecentInput): { before: PastPick[]; lunches: number } {
  const before: PastPick[] = [];
  const windows = new Set<string>();
  const add = (k: string, dishId: number | null, restaurant: string | null) => {
    if (daysBetween(k, windowKey) < 1) return;
    windows.add(k);
    const ago = lunchesApart(k, windowKey);
    if (dishId !== null && ago <= PAST_LUNCHES) before.push({ ago, dishId, restaurant });
  };
  const placeOf = (pick: string) => pick.slice(pick.indexOf('@') + 1);
  const kept = (k: string) => daysBetween(k, windowKey) <= RECENT_DAYS;
  for (const [k, picks] of Object.entries(shown)) if (kept(k)) picks.forEach((p, i) => add(k, dishOf(p), i === 0 ? placeOf(p) : null));
  for (const [k, pick] of Object.entries(announced)) if (kept(k)) add(k, dishOf(pick), placeOf(pick));
  for (const e of events) {
    if (e.type === 'response') add(e.windowKey, e.dishId, e.action === 'go' ? e.restaurant : null);
    // "Didn't go" says nothing about where the user ate.
    if (e.type === 'confirm') add(e.windowKey, e.dishId, e.outcome === 'didnt_go' ? null : e.restaurant);
  }
  return { before, lunches: windows.size };
}

/**
 * Picks already shown for this lunch and not passed, in the order they were
 * shown.  The first one still available leads, so the pick does not change
 * under the user, and "See the three again" repeats the same order.
 */
export function openPicks(shown: ShownPicks, windowKey: string, skip: readonly string[]): string[] {
  const passed = new Set(skip.map(dishOf));
  return (shown[windowKey] ?? []).filter((p) => !passed.has(dishOf(p)));
}
