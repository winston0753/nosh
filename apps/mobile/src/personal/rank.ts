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
 * 7. A chain's dishes count for less (×0.4), so independent places come first and a
 *    chain fills in where little else fits (D071).  It needs a mark in the data.
 * 8. With a `turn`, which every pick in the app has, the dish's own score comes from
 *    `variety.ts` in place of 2 and the restaurant part of 5: each lunch has its own
 *    kind of pick and its own loved dish, and what the last lunches had rests (D076).
 * 9. Ties break by not shown recently, then an independent place, then the nearer
 *    one, then dish ID, then restaurant name.
 */

import { kmTo, walkFactor, type Distances } from './area/nearby';
import { fitsFor, type Fit, type Kind, type Turn } from './variety';
import type { DayKey, Dish, Offer, PilotData, Restaurant } from './types';

export const LIKED_SCORE = 0.42;
export const TRIED_FACTOR = 0.7;
export const RECENT_FACTOR = 0.5;
export const ANOTHER_PENALTY = 0.8;
/** An independent place goes before a chain that fits as well. */
export const CHAIN_FACTOR = 0.4;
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
  /** The date and the last lunches, so that each day points somewhere else (D076).  Without it, the most alike dish always wins. */
  turn?: Turn;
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
  /** When it closes (null: not known), and the loved dish it eats like (null: none), if the server said so (D074). */
  closes?: number | null;
  like?: { name: string; shared: readonly string[] } | null;
  /** How far from the loved dishes it is; missing while nothing is loved, and for the server's picks. */
  kind?: Kind;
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

interface Like {
  score: number;
  /** What the two dishes share, in words. */
  shared: string;
  from: number;
}

/** For each dish that eats like a liked one, the liked dish it eats like most. */
function bestLikes(data: PilotData, liked: readonly number[]): Map<number, Like> {
  const best = new Map<number, Like>();
  for (const from of liked) {
    for (const [id, score, shared] of data.nb[from] ?? []) {
      if (score > (best.get(id)?.score ?? 0)) best.set(id, { score, shared, from });
    }
  }
  return best;
}

/** Why a dish fits, in words that are true of it whatever the day asked for. */
function reason(data: PilotData, { kind, like }: Fit): string {
  const name = like && data.dishes[like.id]?.name;
  if (!kind) return 'Popular nearby. Add dishes you enjoy to tailor this.';
  if (kind === 'broader' || !name) return 'Something further out: not like the dishes you love.';
  return `${kind === 'familiar' ? 'Eats like' : 'A step from'} ${name}${like.shared ? `: both built on ${like.shared}` : ''}.`;
}

/** Every dish that can be suggested, scored but in no order. */
function scoreLunch(data: PilotData, input: RankInput): { candidates: Candidate[]; openCount: number } {
  const { day, minute: t } = input;
  const open = data.restaurants
    .map((r) => ({ r, until: openUntil(r, day, t) }))
    .filter((x): x is { r: Restaurant; until: number } => x.until !== null);
  const tried = new Set(input.tried);
  const liked = new Set(input.liked);
  const recent = new Set(input.recent ?? []);
  const passed = new Set(input.skip.map((k) => Number(k.split('@')[0])));
  const fits = turnFits(data, input, open.map((x) => x.r));
  const likes = fits ? null : bestLikes(data, input.liked);
  const cands: Candidate[] = [];

  for (const { r, until } of open) {
    const km = input.distances ? kmTo(input.distances, r) : undefined;
    for (const o of r.offers) {
      const d = data.dishes[o.d];
      if (!isLunchMain(d) || o.lunch === false) continue;
      if (passed.has(o.d)) continue;
      let s: number;
      let why: string;
      const fit = fits?.dish(o.d);
      if (fit) {
        s = fit.score;
        why = liked.has(o.d) ? 'One you already enjoy.' : reason(data, fit);
      } else if (liked.has(o.d)) {
        s = LIKED_SCORE;
        why = 'One you already enjoy.';
      } else if (!input.liked.length) {
        s = 0.3 + (4 - (d.fam ?? 3)) * 0.05;
        why = 'Popular nearby. Add dishes you enjoy to tailor this.';
      } else {
        const like = likes?.get(o.d);
        s = like?.score ?? 0;
        const fromDish = like && data.dishes[like.from];
        why = fromDish
          ? `Eats like ${fromDish.name}${like.shared ? `: both built on ${like.shared}` : ''}.`
          : 'Something new for you.';
      }
      if (tried.has(o.d)) s *= TRIED_FACTOR;
      if (recent.has(o.d)) s *= RECENT_FACTOR;
      s *= fits ? fits.place(r.name) : Math.pow(ANOTHER_PENALTY, input.penalties[r.name] ?? 0);
      if (km !== undefined) s *= walkFactor(km);
      if (r.chain) s *= CHAIN_FACTOR;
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
        ...(fit?.kind && { kind: fit.kind }),
      });
    }
  }

  return { candidates: cands, openCount: open.length };
}

/** Null without a `turn`. */
function turnFits(data: PilotData, { turn, liked, skip, penalties }: RankInput, open: readonly Restaurant[]): ReturnType<typeof fitsFor> | null {
  if (!turn) return null;
  const passed = [...new Set(skip.map((k) => Number(k.split('@')[0])))];
  const ids = new Set<number>();
  for (const r of open) for (const o of r.offers) if (o.lunch !== false && isLunchMain(data.dishes[o.d]) && !passed.includes(o.d)) ids.add(o.d);
  const passedPlaces = new Set(Object.keys(penalties).filter((name) => penalties[name] > 0));
  return fitsFor({ data, liked, passed, passedPlaces, ids, turn });
}

/** Which of two candidates goes first. */
function byRank({ recent }: RankInput) {
  const rested = new Set(recent ?? []);
  const far = (c: Candidate) => c.km ?? Number.MAX_VALUE;
  return (a: Candidate, b: Candidate) =>
    b.score - a.score ||
    Number(rested.has(a.dishId)) - Number(rested.has(b.dishId)) ||
    Number(!!a.restaurant.chain) - Number(!!b.restaurant.chain) ||
    far(a) - far(b) ||
    a.dishId - b.dishId ||
    a.restaurant.name.localeCompare(b.restaurant.name);
}

export function rankLunch(data: PilotData, input: RankInput): RankResult {
  const { candidates, openCount } = scoreLunch(data, input);
  candidates.sort(byRank(input));
  return { candidates, openCount, dishCount: new Set(candidates.map((c) => c.dishId)).size };
}

/**
 * The candidate in front: of the first of `leads` ("dishId@restaurant") that can be
 * suggested, or else of them all.  The same as the first one `rankLunch` gives, without
 * sorting the rest, which takes most of its time in an area with many restaurants.
 */
export function topPick(data: PilotData, input: RankInput, leads: readonly string[] = []): Candidate | undefined {
  const { candidates } = scoreLunch(data, input);
  const order = byRank(input);
  const first = (list: readonly Candidate[]) =>
    list.reduce<Candidate | undefined>((best, c) => (best && order(best, c) <= 0 ? best : c), undefined);
  for (const lead of leads) {
    const found = first(candidates.filter((c) => candidateKey(c.dishId, c.restaurant.name) === lead));
    if (found) return found;
  }
  return first(candidates);
}
