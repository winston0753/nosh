/** Plays lunches day after day through the app's own picks, and checks what D077 promises. */

import { sessionFor, tasteInputs, type NoshEvent } from '../events';
import { lunchPicks } from '../lunchPicks';
import { localDate } from '../mealWindow';
import { candidateKey, type Candidate } from '../rank';
import { pastPicks, recentDishes, type ShownPicks } from '../recent';
import { DAY_KEYS, type PilotData } from '../types';
import { COUSIN_FROM, likeness } from '../variety';

export interface Day {
  date: string;
  /** The first pick, then the two after Another. */
  three: Candidate[];
}

/** `days` weekdays from Monday 4 January 2027.  Only the first pick is on screen each day, and nothing is eaten. */
export function play(data: PilotData, liked: readonly number[], days = 20, old = false): Day[] {
  const events: NoshEvent[] = [];
  const shown: ShownPicks = {};
  const out: Day[] = [];
  for (let i = 0; out.length < days; i += 1) {
    const at = new Date(2027, 0, 4 + i, 9);
    if (at.getDay() === 0 || at.getDay() === 6) continue;
    const date = localDate(at);
    const windowKey = `${date}#lunch`;
    const past = { shown, announced: {}, events };
    const { open } = lunchPicks({
      data, windowKey, session: sessionFor(events, windowKey), shown, announced: {},
      rank: {
        day: DAY_KEYS[at.getDay()], minute: 735, ...tasteInputs(liked, events), recent: recentDishes(windowKey, past),
        ...(!old && { turn: { date, ...pastPicks(windowKey, past) } }),
      },
    });
    if (open[0]) shown[windowKey] = [candidateKey(open[0].dishId, open[0].restaurant.name)];
    out.push({ date, three: open });
  }
  return out;
}

export const alike = (data: PilotData, a: number, b: number) => likeness(data.nb, a, b).score;
export const cousins = (data: PilotData, a: number, b: number) => alike(data, a, b) >= COUSIN_FROM;

/** How often each promise is broken. */
export function broken(data: PilotData, days: readonly Day[]) {
  const firsts = days.map((d) => d.three[0]);
  const near = (gap: number, same: (a: Candidate, b: Candidate) => boolean) =>
    firsts.filter((c, i) => firsts.slice(Math.max(0, i - gap), i).some((b) => same(b, c))).length;
  return {
    sameDishInAWeek: near(4, (a, b) => a.dishId === b.dishId),
    cousinsInThreeDays: near(2, (a, b) => cousins(data, a.dishId, b.dishId)),
    placeInThreeDays: near(2, (a, b) => a.restaurant.name === b.restaurant.name),
    cousinsInOneLunch: days.filter(({ three: [a, b, c] }) => !c || [[a, b], [a, c], [b, c]].some(([x, y]) => cousins(data, x.dishId, y.dishId))).length,
    placeTwiceInOneLunch: days.filter(({ three }) => new Set(three.map((c) => c.restaurant.name)).size < 3).length,
  };
}
