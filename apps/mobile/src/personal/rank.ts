/**
 * Lunch ranking, ported from the lunch-pick prototype
 * (prototypes/lunch-pick/index.html, `rank()`).  Pure and deterministic: the
 * same inputs always give the same order, and there is no model call (D041).
 *
 * 1. Keep restaurants open for at least 30 minutes after the chosen time, and
 *    their dishes that are mains and fit lunch (not dinner- or breakfast-only,
 *    as a dish or on that restaurant's own menus).
 * 2. Score each dish by its best precomputed similarity to a liked dish.  A
 *    liked dish gets a fixed familiar score (0.42).  With no liked dishes,
 *    familiar dishes score higher (popular fallback).
 * 3. A dish already eaten counts for less (×0.7).
 * 4. A dish shown at a lunch in the past week counts for less (×0.5), so other
 *    dishes get a turn (D055).
 * 5. Each Another on a restaurant multiplies its dishes by 0.8.  The passed dish
 *    is removed at every restaurant for this lunch, so the picks are always
 *    different dishes (D055).
 * 6. While the phone knows how far each restaurant is, a walk of more than ten
 *    minutes counts for less (D070).
 * 7. Ties break by not shown recently, then the nearer place, then dish ID, then restaurant name.
 */

import { kmTo, walkFactor, type Distances } from './area/nearby';
import type { DayKey, Dish, Offer, PilotData, Restaurant } from './types';

export const LIKED_SCORE = 0.42;
export const TRIED_FACTOR = 0.7;
export const RECENT_FACTOR = 0.5;
export const ANOTHER_PENALTY = 0.8;
export const MIN_OPEN_MINUTES = 30;

export interface RankInput {
  day: DayKey;
  /** Chosen lunch time, minutes after local midnight. */
  minute: number;
  /** Taste seeds: dishes the user enjoys, in order (earlier wins ties). */
  liked: readonly number[];
  /** Dishes already eaten. */
  tried: readonly number[];
  /** Dishes shown at earlier lunches in the past week (`recentDishes`). */
  recent?: readonly number[];
  /** Passed candidates, as `candidateKey(dishId, restaurantName)`. */
  skip: readonly string[];
  /** Number of Anothers per restaurant name in this meal. */
  penalties: Readonly<Record<string, number>>;
  /** How far each restaurant is; without it, distance plays no part. */
  distances?: Distances | null;
}

export interface Candidate {
  restaurant: Restaurant;
  offer: Offer;
  dish: Dish;
  dishId: number;
  score: number;
  why: string;
  /** Closing time of the open span that covers the lunch time. */
  openUntil: number;
  isNew: boolean;
  /** Kilometers in a straight line, when known.  Never saved. */
  km?: number | null;
}

export interface RankResult {
  candidates: Candidate[];
  openCount: number;
  dishCount: number;
}

export function candidateKey(dishId: number, restaurantName: string): string {
  return `${dishId}@${restaurantName}`;
}

/** Closing minute of the span that keeps the restaurant open ≥30 min after `t`, or null. */
export function openUntil(r: Restaurant, day: DayKey, t: number): number | null {
  const span = (r.hours[day] ?? []).find(([a, b]) => a <= t && t + MIN_OPEN_MINUTES <= b);
  return span ? span[1] : null;
}

export function isLunchMain(d: Dish | undefined): d is Dish {
  return !!d && d.role === 'main' && d.meal !== 'dinner' && d.meal !== 'breakfast';
}

function similarity(data: PilotData, a: number, b: number): [number, string] {
  const hit = (data.nb[a] ?? []).find((x) => x[0] === b);
  return hit ? [hit[1], hit[2]] : [0, ''];
}

export function rankLunch(data: PilotData, input: RankInput): RankResult {
  const { day, minute: t } = input;
  const open = data.restaurants
    .map((r) => ({ r, until: openUntil(r, day, t) }))
    .filter((x): x is { r: Restaurant; until: number } => x.until !== null);
  const tried = new Set(input.tried);
  const liked = new Set(input.liked);
  const recent = new Set(input.recent ?? []);
  const passed = new Set(input.skip.map((k) => Number(k.split('@')[0])));
  const cands: Candidate[] = [];

  for (const { r, until } of open) {
    const km = input.distances ? kmTo(input.distances, r) : undefined;
    for (const o of r.offers) {
      const d = data.dishes[o.d];
      if (!isLunchMain(d) || o.lunch === false) continue;
      if (passed.has(o.d)) continue;
      let s: number;
      let why: string;
      if (liked.has(o.d)) {
        s = LIKED_SCORE;
        why = 'One you already enjoy.';
      } else if (!input.liked.length) {
        s = 0.3 + (4 - (d.fam ?? 3)) * 0.05;
        why = 'Popular nearby. Add dishes you enjoy to tailor this.';
      } else {
        let best = 0;
        let shared = '';
        let from: number | null = null;
        for (const l of input.liked) {
          const [v, w] = similarity(data, l, o.d);
          if (v > best) {
            best = v;
            shared = w;
            from = l;
          }
        }
        s = best;
        const fromDish = from !== null ? data.dishes[from] : undefined;
        why = fromDish
          ? `Eats like ${fromDish.name}${shared ? `: both built on ${shared}` : ''}.`
          : 'Something new for you.';
      }
      if (tried.has(o.d)) s *= TRIED_FACTOR;
      if (recent.has(o.d)) s *= RECENT_FACTOR;
      s *= Math.pow(ANOTHER_PENALTY, input.penalties[r.name] ?? 0);
      if (km !== undefined) s *= walkFactor(km);
      cands.push({
        restaurant: r,
        offer: o,
        dish: d,
        dishId: o.d,
        score: s,
        why,
        openUntil: until,
        isNew: !liked.has(o.d) && !tried.has(o.d),
        ...(km !== undefined && { km }),
      });
    }
  }

  const far = (c: Candidate) => c.km ?? Number.MAX_VALUE;
  cands.sort(
    (a, b) =>
      b.score - a.score ||
      Number(recent.has(a.dishId)) - Number(recent.has(b.dishId)) ||
      far(a) - far(b) ||
      a.dishId - b.dishId ||
      a.restaurant.name.localeCompare(b.restaurant.name),
  );
  return {
    candidates: cands,
    openCount: open.length,
    dishCount: new Set(cands.map((c) => c.dishId)).size,
  };
}
