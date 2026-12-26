/** Where a finger can tap a town on the Map tab: its bowl, and its name wherever the map put it. */

import { mapCamera, mapToScreen, type Screen } from './camera';
import { labelRect, overlaps, TOWN_RADIUS, wordScale, type NamePlaces, type Rect } from './labels';
import type { Town } from './roads';

/** The smallest comfortable target. */
export const TAP = 44;
/** A bowl's target reaches a little past its edge, in map units. */
const REACH = 100;
/** Room under the bowl for a name whose place is not known yet. */
const NAME_ROOM = 20;

export interface TownTarget {
  town: Town;
  bowl: Rect;
  /** Null until the map has placed its names, or when it cannot be drawn. */
  name: Rect | null;
}

/** Grown to `TAP` each way where nothing else is, a point at a time on both sides. */
function roomy(rect: Rect, others: readonly Rect[]): Rect {
  const near = others.filter((o) => !overlaps(rect, o));
  let out = rect;
  const grow = (next: Rect) => {
    if (near.some((o) => overlaps(next, o))) return false;
    out = next;
    return true;
  };
  for (const [side, size] of [['y', 'h'], ['x', 'w']] as const) {
    while (out[size] < TAP) {
      const after = grow({ ...out, [size]: out[size] + 1 });
      const before = out[size] < TAP && grow({ ...out, [side]: out[side] - 1, [size]: out[size] + 1 });
      if (!after && !before) break;
    }
  }
  return out;
}

/** In screen points, in the order of `towns`. */
export function townTargets(screen: Screen, towns: readonly Town[], names: NamePlaces | null): TownTarget[] {
  const camera = mapCamera(screen);
  const words = wordScale(screen);
  const middle = mapToScreen(screen, camera, { x: 560, y: 800 });
  const around = (t: Town, r: number): Rect => {
    const p = mapToScreen(screen, camera, t);
    return { x: p.x - r * camera.s, y: p.y - r * camera.s, w: 2 * r * camera.s, h: 2 * r * camera.s };
  };
  const drawn = towns.map((t) => {
    const label = names?.get(t.dishId);
    if (!label) return null;
    const box = labelRect(t, label, camera.s / words); // in label points from the middle of the map
    return { x: middle.x + box.x * words, y: middle.y + box.y * words, w: box.w * words, h: box.h * words };
  });
  const bowls = towns.map((t) => around(t, TOWN_RADIUS));
  const grown = [...drawn];
  drawn.forEach((rect, i) => {
    if (rect) grown[i] = roomy(rect, [...grown, ...bowls].filter((o, k): o is Rect => o !== null && k !== i && k !== towns.length + i));
  });
  return towns.map((town, i) => {
    const bowl = around(town, REACH);
    return { town, bowl: grown[i] ? bowl : { ...bowl, h: bowl.h + NAME_ROOM }, name: grown[i] };
  });
}
