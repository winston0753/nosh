/**
 * The named areas a lunch can be in (D069).  The phone turns its location into one
 * of these by itself: each area has a few points, and the nearest one names it.
 * Built by scripts/gen_areas.py.  Pure, so it can be tested without a phone.
 */

import type { PilotData } from '../types';
import list from './areas.json';

export interface Area {
  /** The name the server knows ("san-mateo-downtown").  Permanent. */
  id: string;
  name: string;
  /** The heading it is listed under. */
  group: string;
  /** The city to add to a street address. */
  city: string;
  /** Cities whose addresses belong to it. */
  cities: string[];
  /** [latitude, longitude] of a few places in it. */
  points: number[][];
  /** Set for a circle inside another area; it is looked at first. */
  radius_km?: number;
}

export interface Point {
  latitude: number;
  longitude: number;
}

/** Where the phone is, in names only. */
export interface Placed {
  /** The area the phone is in, or null when it is in none of them. */
  here: Area | null;
  /** The area with dishes to pick from: `here`, or one close by, or null. */
  use: Area | null;
}

export const AREAS: readonly Area[] = list;
/** Every restaurant in data built before areas existed is here. */
export const FIRST_AREA = 'san-mateo-downtown';
/** Farther than this from every point is outside the areas. */
export const EDGE_KM = 5;
/** How far away an area with dishes may be and still count as nearby. */
const NEARBY_KM = 3;

const byId = new Map(AREAS.map((a) => [a.id, a]));
export const areaById = (id: string): Area | undefined => byId.get(id);

/** Flat distance; exact enough across a bay. */
export function km(p: Point, [lat, lon]: readonly number[]): number {
  const y = (p.latitude - lat) * 111.2;
  const x = (p.longitude - lon) * 111.2 * Math.cos((lat * Math.PI) / 180);
  return Math.hypot(x, y);
}
/** From the edge of a circle, or from the nearest point. */
export const distance = (p: Point, a: Area) => Math.max(0, Math.min(...a.points.map((at) => km(p, at))) - (a.radius_km ?? 0));

function nearest(p: Point, areas: readonly Area[], limit: number): Area | null {
  let best: Area | null = null;
  let least = limit;
  for (const a of areas) {
    const d = distance(p, a);
    if (d < least) {
      least = d;
      best = a;
    }
  }
  return best;
}

export function placeAt(p: Point, ready: readonly Area[]): Placed {
  const circle = AREAS.find((a) => a.radius_km !== undefined && distance(p, a) === 0);
  const here = circle ?? nearest(p, AREAS.filter((a) => a.radius_km === undefined), EDGE_KM);
  const use = here && ready.includes(here) ? here : nearest(p, ready, NEARBY_KM);
  return { here, use };
}

/** Areas with at least one restaurant that can be suggested (it has dishes and hours), and only those the data calls ready when it says so. */
export function readyAreas(data: PilotData): Area[] {
  const ids = new Set(
    data.restaurants
      .filter((r) => r.offers.length > 0 && Object.values(r.hours).some((spans) => spans.length > 0))
      .map((r) => r.area ?? FIRST_AREA),
  );
  return AREAS.filter((a) => ids.has(a.id) && (!data.ready || data.ready.includes(a.id)));
}

export interface AreaHit {
  area: Area;
  /** The city that was meant, when neither the area's name nor its heading says it. */
  city: string | null;
}

/** For comparing: no case, accents or punctuation. */
const simple = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The areas whose name, cities or heading contain the words, those with them in the name first; all of them without any. */
export function searchAreas(areas: readonly Area[], query: string): AreaHit[] {
  const q = simple(query);
  const has = (text: string) => simple(text).includes(q);
  const short = (area: Area) => q === 'sf' && area.city === 'San Francisco';
  const hits = areas.flatMap((area): AreaHit[] => {
    if (short(area) || has(area.name) || has(area.group)) return [{ area, city: null }];
    const city = area.cities.find(has);
    return city ? [{ area, city }] : [];
  });
  // "Santa Clara" is a city and its county: the city must not be somewhere down the county's list.
  return [...hits.filter((h) => has(h.area.name)), ...hits.filter((h) => !has(h.area.name))];
}

/** The restaurant's name in a pick ("dishId@restaurant"). */
export const restaurantOf = (pick: string) => pick.slice(pick.indexOf('@') + 1);

/** The picks at a restaurant in this data: passes and shown picks of another area do not count. */
export function picksIn(data: PilotData, picks: readonly string[]): string[] {
  const names = new Set(data.restaurants.map((r) => r.name));
  return picks.filter((k) => names.has(restaurantOf(k)));
}

/** The same data with only this area's restaurants.  Every dish stays, for the journal and the map. */
export function dataIn(data: PilotData, areaId: string): PilotData {
  const restaurants = data.restaurants.filter((r) => (r.area ?? FIRST_AREA) === areaId);
  return restaurants.length === data.restaurants.length ? data : { ...data, restaurants };
}
