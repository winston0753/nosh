/**
 * The day's towns and the "eats like" roads between them, ready to draw.
 *
 * Both ends tried: a solid orange road.  One end tried: dotted.  Neither: none.
 * A road bends around other towns; one that cannot is left out, because a line
 * through a third town reads as a link to it.
 */

import type { Atlas, MapPoint, Place } from './atlas';
import type { MapHistory } from './mapDay';

export interface Town extends Place {
  tried: boolean;
  loved: boolean;
  /** 0 to 2 for today's picks, else -1. */
  pick: number;
}

export interface Road {
  a: number;
  b: number;
  solid: boolean;
  path: string;
  /** The welcome picture's road, seen from close by. */
  wide?: boolean;
}

/** A town is 85 units in radius; this leaves a gap beside it. */
const CLEAR = 104;
const BENDS = [0.12, -0.12, 0.3, -0.3, 0.5, -0.5];
/** Roads at one town, so that no town becomes a knot. */
const MAX_AT_TOWN = 3;

export function dayTowns(atlas: Atlas, towns: readonly number[], history: MapHistory, picks: readonly number[]): Town[] {
  const tried = new Set(history.tried);
  const loved = new Set(history.loved);
  return towns.flatMap((id) => {
    const p = atlas.places.get(id);
    return p ? [{ ...p, tried: tried.has(id), loved: loved.has(id), pick: picks.indexOf(id) }] : [];
  });
}

function bendPoint(a: MapPoint, b: MapPoint, bend: number): MapPoint {
  return { x: (a.x + b.x) / 2 - (b.y - a.y) * bend, y: (a.y + b.y) / 2 + (b.x - a.x) * bend };
}

/** A curve from a to b that stays clear of every other town, or null. */
export function route(a: MapPoint, b: MapPoint, others: readonly MapPoint[]): string | null {
  for (const bend of BENDS) {
    const c = bendPoint(a, b, bend);
    let clear = true;
    for (let i = 1; i < 16 && clear; i += 1) {
      const t = i / 16;
      const x = (1 - t) * (1 - t) * a.x + 2 * t * (1 - t) * c.x + t * t * b.x;
      const y = (1 - t) * (1 - t) * a.y + 2 * t * (1 - t) * c.y + t * t * b.y;
      clear = others.every((o) => Math.hypot(o.x - x, o.y - y) > CLEAR);
    }
    if (clear) return `M${a.x} ${a.y}Q${c.x} ${c.y} ${b.x} ${b.y}`;
  }
  return null;
}

export function dayRoads(atlas: Atlas, towns: readonly Town[]): Road[] {
  const pairs: { a: Town; b: Town; like: number }[] = [];
  towns.forEach((a, i) =>
    towns.slice(i + 1).forEach((b) => {
      const like = a.tried || b.tried ? atlas.likeness(a.dishId, b.dishId) : 0;
      if (like > 0) pairs.push({ a, b, like });
    }),
  );
  pairs.sort((p, q) => q.like - p.like || p.a.dishId - q.a.dishId || p.b.dishId - q.b.dishId);
  const roads: Road[] = [];
  const at = new Map<number, number>();
  const count = (t: Town) => at.get(t.dishId) ?? 0;
  for (const { a, b } of pairs) {
    // An untried town needs only the one road that explains it.
    if (count(a) >= (a.tried ? MAX_AT_TOWN : 1) || count(b) >= (b.tried ? MAX_AT_TOWN : 1)) continue;
    const path = route(a, b, towns.filter((t) => t !== a && t !== b));
    if (!path) continue;
    roads.push({ a: a.dishId, b: b.dishId, solid: a.tried && b.tried, path });
    at.set(a.dishId, count(a) + 1);
    at.set(b.dishId, count(b) + 1);
  }
  return roads;
}
