/**
 * Today's picks in order, as plain functions over the existing ranking (`rankLunch`),
 * passes (D055) and reminder rules.  Nothing here scores a dish.
 *
 * The screen shows one pick but needs the next ones too, for "Swipe up for …" and
 * for the rings on the map.  They are found by replaying "another" on the pick in
 * front, so what the pill promises is exactly what the swipe brings.
 */

import { announcedFirst, DECK_SIZE } from './deck';
import type { MealSession } from './events';
import { candidateKey, rankLunch, type Candidate, type RankInput } from './rank';
import { openPicks, type ShownPicks } from './recent';
import type { AnnouncedPicks } from './reminder';
import type { PilotData } from './types';

export interface PicksInput {
  data: PilotData;
  windowKey: string;
  /** Everything the ranking needs except what this lunch's passes change. */
  rank: Omit<RankInput, 'skip' | 'penalties'>;
  session: Pick<MealSession, 'skip' | 'penalties'>;
  shown: ShownPicks;
  announced: AnnouncedPicks;
}

export interface LunchPicks {
  /** Dish IDs passed so far, oldest first. */
  passed: number[];
  /** The pick in front, then the ones after it, up to three with the passed ones. */
  open: Candidate[];
}

/**
 * The best candidate after these passes.  The pick already shown for this lunch
 * leads, so it does not change under the user; else the one the reminder named.
 */
function front(i: PicksInput, skip: readonly string[], penalties: Readonly<Record<string, number>>): Candidate | undefined {
  const { candidates } = rankLunch(i.data, { ...i.rank, skip, penalties });
  const keys = new Set(candidates.map((c) => candidateKey(c.dishId, c.restaurant.name)));
  const lead = openPicks(i.shown, i.windowKey, skip).find((k) => keys.has(k)) ?? i.announced[i.windowKey];
  return announcedFirst(candidates, lead)[0];
}

export function lunchPicks(i: PicksInput): LunchPicks {
  const skip = [...i.session.skip];
  const penalties = { ...i.session.penalties };
  const passed = skip.map((k) => Number(k.split('@')[0]));
  const open: Candidate[] = [];
  while (passed.length + open.length < DECK_SIZE) {
    const c = front(i, skip, penalties);
    if (!c) break;
    open.push(c);
    skip.push(candidateKey(c.dishId, c.restaurant.name));
    penalties[c.restaurant.name] = (penalties[c.restaurant.name] ?? 0) + 1;
  }
  return { passed, open };
}
