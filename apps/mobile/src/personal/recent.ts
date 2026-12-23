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

/**
 * Picks already shown for this lunch and not passed, in the order they were
 * shown.  The first one still available leads, so the pick does not change
 * under the user, and "See the three again" repeats the same order.
 */
export function openPicks(shown: ShownPicks, windowKey: string, skip: readonly string[]): string[] {
  const passed = new Set(skip.map(dishOf));
  return (shown[windowKey] ?? []).filter((p) => !passed.has(dishOf(p)));
}
