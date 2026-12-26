/**
 * How far each restaurant is, and what that changes on Today (D070): which
 * restaurants count, how much a walk costs in the ranking, and the words for it.
 * Pure.  Distances live in memory only; nothing here saves them.
 */

import type { PilotData, Restaurant } from '../types';
import { distance, EDGE_KM, FIRST_AREA, km, restaurantOf, type Area, type Point } from './areas';

/** Kilometers in a straight line, by `placeKey`.  A restaurant without an exact point is not in it. */
export type Distances = Readonly<Record<string, number>>;

/** A restaurant of another area counts when it is this close to the phone. */
export const ACROSS_KM = 2;
/** A pick already made in another area stays until the phone is known to be this far from it: not at the first step past ACROSS_KM. */
export const LEFT_KM = 3;
/** Farther than this, the card says nothing about the way there. */
export const FAR_KM = 5;
/** Streets are longer than the straight line, and people walk 4.8 km an hour. */
const DETOUR = 1.3;
const WALK_KMH = 4.8;
const KM_PER_MILE = 1.609;

/** Up to EASY_MINUTES a walk costs nothing; from LONG_MINUTES on it halves the score. */
export const EASY_MINUTES = 10;
export const LONG_MINUTES = 30;
export const LONG_FACTOR = 0.5;
/** No exact point: neither close nor far. */
export const UNKNOWN_FACTOR = 0.8;

/** Chains repeat a name, sometimes within one area, so the address is part of it. */
const placeKey = (r: Restaurant) => `${r.area ?? FIRST_AREA}|${r.name}|${r.address}`;
/** Limits make new objects of the same restaurants. */
export const samePlace = (a: Restaurant, b: Restaurant) => a === b || placeKey(a) === placeKey(b);

export function distancesFrom(p: Point, restaurants: readonly Restaurant[]): Distances {
  return Object.fromEntries(restaurants.flatMap((r) => (r.at ? [[placeKey(r), km(p, r.at)]] : [])));
}

/** Null when it is not known. */
export const kmTo = (distances: Distances, r: Restaurant): number | null => distances[placeKey(r)] ?? null;

export const walkMinutes = (far: number) => Math.max(1, Math.ceil(((far * DETOUR) / WALK_KMH) * 60));

export function walkFactor(far: number | null): number {
  if (far === null) return UNKNOWN_FACTOR;
  const over = (walkMinutes(far) - EASY_MINUTES) / (LONG_MINUTES - EASY_MINUTES);
  return 1 - (1 - LONG_FACTOR) * Math.min(1, Math.max(0, over));
}

const miles = (far: number) => (far / KM_PER_MILE).toFixed(1);

/** "6 min walk" or "1.4 mi away"; null when it is not known, or too far to matter. */
export function walkLabel(far: number | null | undefined): string | null {
  if (far === null || far === undefined || far > FAR_KM) return null;
  const minutes = walkMinutes(far);
  return minutes <= LONG_MINUTES ? `${minutes} min walk` : `${miles(far)} mi away`;
}

/** The same as a sentence, which has room to say that it is an estimate. */
export function walkNote(far: number | null | undefined): string | null {
  if (far === null || far === undefined || far > FAR_KM) return null;
  const minutes = walkMinutes(far);
  return minutes <= LONG_MINUTES ? `About a ${minutes} minute walk` : `About ${miles(far)} miles away`;
}

/** Restaurants of other areas that someone in this one can have been shown: the phone can be EDGE_KM from it, and they ACROSS_KM from the phone. */
export function acrossBorder(data: PilotData, area: Area): Restaurant[] {
  return data.restaurants.filter((r) => {
    if ((r.area ?? FIRST_AREA) === area.id || !r.at) return false;
    return distance({ latitude: r.at[0], longitude: r.at[1] }, area) <= EDGE_KM + ACROSS_KM;
  });
}

/** The restaurants of `acrossBorder` that the phone has left behind, by the last distances known. */
export const leftBehind = (across: readonly Restaurant[], distances: Distances): Restaurant[] =>
  across.filter((r) => (kmTo(distances, r) ?? 0) > LEFT_KM);

export interface PlacesInput {
  /** Only the restaurants of the lunch area. */
  here: PilotData;
  /** `acrossBorder`. */
  across: readonly Restaurant[];
  /** Picks this lunch already has ("dishId@restaurant"), the leading one first: their restaurants stay, also across the border. */
  picks: readonly string[];
  /** Set only while the phone's position is known. */
  near?: { distances: Distances; everywhere: readonly Restaurant[] } | null;
  /** The pick a reminder named.  It was planned without distances, so it means the area's own branch. */
  announced?: string;
  /** The branches this lunch's picks were on screen with. */
  seen?: readonly Restaurant[];
}

/**
 * The restaurants a lunch can use: the area's own, those across its border that are
 * close to the phone, and those of picks already made.  With distances, one branch
 * is kept for each name, because a pick is known by its dish and restaurant name.
 * The same object as `here` when that changes nothing.
 */
export function placesFor({ here, across, picks, near = null, announced, seen = [] }: PlacesInput): PilotData {
  const own = new Set(here.restaurants);
  const named = new Set(picks.map(restaurantOf));
  const farTo = (r: Restaurant) => (near && kmTo(near.distances, r)) ?? Infinity;
  const extra = new Set([
    ...(near?.everywhere.filter((r) => farTo(r) <= ACROSS_KM) ?? []),
    ...across.filter((r) => named.has(r.name)),
  ]);
  const all = [...here.restaurants, ...[...extra].filter((r) => !own.has(r))];

  const branches = new Map<string, Restaurant[]>();
  for (const r of all) branches.set(r.name, [...(branches.get(r.name) ?? []), r]);
  const offers = (r: Restaurant, pick: string) => r.offers.some((o) => `${o.d}@${r.name}` === pick);
  const restaurants = all.filter((r) => {
    const same = branches.get(r.name) ?? [];
    if (same.length === 1) return true;
    // The branch of the first pick, which leads; for one pick the area's own come first.
    const made = picks.flatMap((k) => same.find((b) => offers(b, k)) ?? [])[0];
    const kept =
      same.find((b) => seen.some((s) => samePlace(s, b))) ??
      (made && !own.has(made) ? made : undefined) ?? // else a pick shown before a restart would lose its dish
      (near ? (same.find((b) => own.has(b) && announced !== undefined && offers(b, announced)) ?? same.reduce((a, b) => (farTo(b) < farTo(a) ? b : a))) : undefined);
    if (kept) return r === kept;
    return own.has(r) || !same.some((b) => own.has(b));
  });
  const unchanged = restaurants.length === here.restaurants.length && restaurants.every((r) => own.has(r));
  return unchanged ? here : { ...here, restaurants };
}
