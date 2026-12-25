/**
 * Picks from the server's options with the phone's position, by the walk rules of
 * D070.  Pure.  The position and the distance stay in memory: the server only
 * learns which restaurant was chosen, never save or log what comes out of here.
 */

import { km, type Point } from '../personal/area/areas';
import { ACROSS_KM, walkFactor } from '../personal/area/nearby';
import type { PickOption } from './types';

export interface Choice {
  option: PickOption;
  /** Kilometers in a straight line; null when the restaurant's point is not known. */
  km: number | null;
}

/** Null when the server should choose by itself: no position, or nothing that counts. */
export function chooseOption(options: readonly PickOption[], area: string, position: Point | null): Choice | null {
  if (!position) return null;
  let best: (Choice & { score: number }) | null = null;
  for (const option of options) {
    const far = option.place_point && km(position, option.place_point);
    if (option.area !== area && (far === null || far > ACROSS_KM)) continue;
    const next = { option, km: far, score: option.score * walkFactor(far) };
    if (!best || compare(next, best) < 0) best = next;
  }
  return best && { option: best.option, km: best.km };
}

type Scored = Choice & { score: number };

/** The better score, then the nearer place, then the same order every time. */
function compare(a: Scored, b: Scored): number {
  return (
    b.score - a.score ||
    (a.km ?? Number.MAX_VALUE) - (b.km ?? Number.MAX_VALUE) ||
    a.option.dish_id - b.option.dish_id ||
    a.option.place_id.localeCompare(b.option.place_id)
  );
}
