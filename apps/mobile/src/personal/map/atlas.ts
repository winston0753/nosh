/**
 * Where every dish lives on the map, for good, and which dishes "eat like" each other.
 *
 * Fourteen spots were laid out by hand in the approved mockup so that any town,
 * its name and the region names stay readable together.  Every dish gets a
 * region (`regions.ts`) and one of that region's spots, chosen from its ID
 * alone, so it never moves: not between days, data builds or app versions.  Many
 * dishes share a spot; the day's map never shows two of them at once.
 *
 * Changing SPOTS, `spotNumber` or a region rule moves towns people already know.
 */

import type { PilotData } from '../types';
import { isLunchMain } from '../rank';
import { regionOf, REGION_NAMES, type RegionName } from './regions';

export interface MapPoint {
  x: number;
  y: number;
}

export interface Spot extends MapPoint {
  id: string;
  region: RegionName;
}

/** Mockup pixels (390 wide, whole map in view) to map units. */
export const at = (x: number, y: number): MapPoint => ({ x: (x - 195) / 0.355 + 560, y: (y - 388) / 0.355 + 800 });

const spot = (id: string, region: RegionName, x: number, y: number): Spot => ({ id, region, ...at(x, y) });

export const SPOTS: readonly Spot[] = [
  spot('B1', 'Bright and sour', 180, 268),
  spot('B2', 'Bright and sour', 105, 238),
  spot('B3', 'Bright and sour', 60, 326),
  spot('B4', 'Bright and sour', 66, 146),
  spot('C1', 'Curry and comfort', 303, 268),
  spot('C2', 'Curry and comfort', 236, 148),
  spot('C3', 'Curry and comfort', 322, 160),
  spot('S1', 'Broth', 212, 362),
  spot('S2', 'Broth', 232, 460),
  spot('S3', 'Broth', 316, 404),
  spot('G1', 'Char and grill', 132, 478),
  spot('G2', 'Char and grill', 58, 424),
  spot('H1', 'Chile and salsa', 98, 588),
  spot('H2', 'Chile and salsa', 226, 598),
];

/** A whole number from a dish ID and a salt: the same on every phone and in every version. */
export function hash(id: number, salt = ''): number {
  let h = 2166136261;
  for (const c of `${salt}:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
}

export interface Place extends Spot {
  dishId: number;
  name: string;
  country: string;
  /** Served for lunch here, so it can be suggested.  Other dishes appear only once tried. */
  lunch: boolean;
  /** 1 (very familiar) to 5. */
  fam: number;
}

export interface Atlas {
  places: ReadonlyMap<number, Place>;
  /** How alike two dishes eat, 0 when there is no road between them. */
  likeness: (a: number, b: number) => number;
  /** Every road that ends at one of these dishes, by the dish at its other end: how alike it eats to each of them. */
  roadsTo: (ids: ReadonlySet<number>) => ReadonlyMap<number, ReadonlyMap<number, number>>;
  /** Lunch dishes in each region. */
  lunchCounts: Readonly<Record<RegionName, number>>;
}

/** Below this, two dishes are not alike enough for a road. */
export const ROAD_MIN = 0.2;

export function placeOf(dishId: number, region: RegionName): Spot {
  const spots = SPOTS.filter((s) => s.region === region);
  return spots[hash(dishId) % spots.length];
}

export function buildAtlas(data: PilotData): Atlas {
  const lunch = new Set<number>();
  for (const r of data.restaurants)
    for (const o of r.offers) if (o.lunch !== false && isLunchMain(data.dishes[o.d])) lunch.add(o.d);

  const places = new Map<number, Place>();
  const lunchCounts = Object.fromEntries(REGION_NAMES.map((r) => [r, 0])) as Record<RegionName, number>;
  for (const [key, dish] of Object.entries(data.dishes)) {
    const dishId = Number(key);
    const region = regionOf(dishId, dish);
    places.set(dishId, {
      ...placeOf(dishId, region),
      dishId,
      name: dish.name,
      country: dish.country,
      lunch: lunch.has(dishId),
      fam: dish.fam ?? 3,
    });
    if (lunch.has(dishId)) lunchCounts[region] += 1;
  }

  // Looked up when asked for: with every dish of the Bay Area there are too many pairs to go through at launch.
  const nb = data.nb;
  const oneWay = (a: number, b: number) => nb[a]?.find((n) => n[0] === b)?.[1] ?? 0;
  const likeness = (a: number, b: number) => {
    const score = Math.max(oneWay(a, b), oneWay(b, a));
    return score < ROAD_MIN ? 0 : score;
  };
  const roadsTo = (ids: ReadonlySet<number>) => {
    const out = new Map<number, Map<number, number>>();
    const add = (from: number, to: number, score: number) => {
      if (score < ROAD_MIN) return;
      const roads = out.get(from) ?? new Map<number, number>();
      out.set(from, roads.set(to, Math.max(roads.get(to) ?? 0, score)));
    };
    for (const id of ids) for (const n of nb[id] ?? []) add(n[0], id, n[1]);
    if (ids.size > 0) for (const key of Object.keys(nb)) for (const n of nb[key]) if (ids.has(n[0])) add(Number(key), n[0], n[1]);
    return out;
  };
  return { places, likeness, roadsTo, lunchCounts };
}
