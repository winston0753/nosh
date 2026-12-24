/** What the onboarding screens show and decide, without how they look. */

import { searchDishes } from '../data';
import { dishCut } from '../dishCuts';
import { SPOTS, type Atlas, type MapPoint, type Place } from '../map/atlas';
import { aim, mapCamera, type Camera, type Screen } from '../map/camera';
import type { RegionName } from '../map/regions';
import type { Road, Town } from '../map/roads';
import type { PilotData } from '../types';

/** Dishes offered as stickers and in the search, as many as before. */
export const OFFERED = 40;

/** Pins the dish, or takes the pin out.  The order of pinning is kept: it is what gets saved. */
export const togglePin = (pins: readonly number[], id: number): number[] =>
  pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id];

/** Every dish served here, the painted ones first, then the most familiar. */
function forShow(data: PilotData): number[] {
  const familiar = searchDishes(data, '', [], Infinity);
  return [...familiar.filter((id) => dishCut(id)), ...familiar.filter((id) => !dishCut(id))];
}

/** The stickers: dishes pinned from the search first, then the ones on show.  A tap never moves a sticker. */
export function stickerDishes(data: PilotData, pins: readonly number[]): number[] {
  const offered = forShow(data).slice(0, OFFERED);
  return [...pins.filter((id) => data.dishes[id] && !offered.includes(id)).reverse(), ...offered];
}

export function cheer(pins: number): string {
  if (pins === 1) return 'Two more will make your first pick sharper';
  if (pins === 2) return 'One more will make your first pick sharper';
  return pins < 6 ? 'That’s plenty for a sharp first pick' : 'That’s quite the map';
}

/**
 * One town for each spot on the map: a pinned dish, or else the first one on show.
 * Dishes share spots, so a second pin on the same spot borrows a free one in its
 * region: here every tap must be seen.  With a region full, the later pin is shown;
 * the earlier one stays pinned, as the sheet shows.
 */
export function pinTowns(atlas: Atlas, data: PilotData, pins: readonly number[]): Town[] {
  const at = new Map<string, Place>();
  for (const id of forShow(data)) {
    const p = atlas.places.get(id);
    if (p && !at.has(p.id)) at.set(p.id, p);
  }
  for (const id of pins) {
    const p = atlas.places.get(id);
    if (!p) continue;
    const taken = (spot: string) => pins.includes(at.get(spot)?.dishId ?? -1) && at.get(spot)?.dishId !== id;
    const free = SPOTS.find((s) => s.region === p.region && !taken(s.id));
    const spot = taken(p.id) && free ? free : p;
    for (const [key, other] of at) if (other.dishId === id && key !== spot.id) at.delete(key);
    at.set(spot.id, { ...p, id: spot.id, x: spot.x, y: spot.y });
  }
  return SPOTS.flatMap((s) => {
    const p = at.get(s.id);
    const pinned = p !== undefined && pins.includes(p.dishId);
    return p ? [{ ...p, tried: pinned, loved: pinned, pick: -1 }] : [];
  });
}

export const pinnedRegions = (atlas: Atlas, pins: readonly number[]): Set<RegionName> =>
  new Set(pins.flatMap((id) => atlas.places.get(id)?.region ?? []));

/** Close to the last pinned town, and the one before it when it is near. */
export function nudgeCamera(screen: Screen, towns: readonly Town[], pins: readonly number[]): { camera: Camera; town: Town | null } {
  const whole = mapCamera(screen);
  const mine = [...pins].reverse().flatMap((id) => towns.find((t) => t.dishId === id) ?? []);
  const middle = (screen.top + screen.mapBottom) / 2;
  if (!mine[0]) return { camera: aim(screen, { x: 560, y: 720 }, middle, whole.s * 1.15), town: null };
  const near = mine.slice(1).find((t) => Math.hypot(t.x - mine[0].x, t.y - mine[0].y) < 420) ?? mine[0];
  const point = { x: (mine[0].x + near.x) / 2, y: (mine[0].y + near.y) / 2 };
  return { camera: aim(screen, point, middle, whole.s * 1.55), town: mine[0] };
}

/** The welcome picture: all five regions, close, with a road running under the dish. */
const HELLO = { s: 0.42, x: 660, y: 790 };
const hello = (x: number, y: number): MapPoint => ({ x: Math.round(HELLO.x + (x - 195) / HELLO.s), y: Math.round(HELLO.y + (y - 390) / HELLO.s) });
const HELLO_POINTS = [[430, 372], [330, 350], [330, 470], [196, 490], [60, 510], [90, 640], [40, 720]].map(([x, y]) => hello(x, y));

export function helloRoad(): Road {
  const [a, ...rest] = HELLO_POINTS.map((p) => `${p.x} ${p.y}`);
  return { a: 0, b: 0, solid: true, wide: true, path: `M${a}C${rest.slice(0, 3).join(' ')}C${rest.slice(3).join(' ')}` };
}

export const helloCamera = (screen: Screen): Camera =>
  aim(screen, HELLO, (screen.h * 390) / 844, HELLO.s * Math.max(screen.w / 390, screen.h / 844));
