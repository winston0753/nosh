/**
 * Each day's picks point somewhere else (D076): 20 weekdays of first picks, played
 * through the app's own code, on invented dishes and, where there is one, on the private
 * data file.  That file is never in the repository, so those tests are skipped elsewhere:
 *
 *   NOSH_PILOT_DATA=/path/to/data.json npx jest variety
 */

import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { alike, broken, cousins, play, type Day } from '../__fixtures__/weeks';
import { dataIn, FIRST_AREA, readyAreas } from '../area/areas';
import { eventIds, type NoshEvent } from '../events';
import { rankLunch, topPick, type RankInput } from '../rank';
import { addShown, lunchesApart, pastPicks } from '../recent';
import { planReminders } from '../reminder';
import { eatsLike, pickCaption, pickClue } from '../taste/copy';
import type { DayKey, OpenSpan, PilotData } from '../types';
import { ADJACENT_FROM, FAMILIAR_FROM, kindFor, LIGHT_REST_FACTOR, OTHER_KIND, REST_FACTOR } from '../variety';

const DAYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hours = Object.fromEntries(DAYS.map((d) => [d, [[660, 900]]])) as Record<DayKey, OpenSpan[]>;
const WORDS = ['noodle soup', 'curry', 'salad', 'burger', 'salsa plate', 'sandwich', 'stew', 'roll'];

/**
 * Eight invented families of eight dishes.  In a family the first four are close cousins,
 * the other four a step from them; between families there is nothing.  Dish 10 is family 1's first.
 */
function families(count = 8, places = 12): PilotData {
  const data: PilotData = { area: 'Testville', built: '2026-01-01', restaurants: [], dishes: {}, nb: {} };
  const ids: number[] = [];
  for (let f = 1; f <= count; f += 1) {
    for (let k = 0; k < 8; k += 1) {
      const id = f * 10 + k;
      ids.push(id);
      data.dishes[id] = { name: `Dish ${id} ${WORDS[f - 1]}`, country: 'Japan', role: 'main', meal: 'either', desc: 'Invented.', fam: 1 + (k % 4) };
      data.nb[id] = [];
      for (let j = 0; j < 8; j += 1) if (j !== k) data.nb[id].push([f * 10 + j, j < 4 && k < 4 ? 0.7 - 0.05 * Math.abs(j - k) : 0.25, 'garlic, rice']);
    }
  }
  for (let p = 0; p < places; p += 1) {
    data.restaurants.push({
      name: `Place ${p}`, address: `${p} Example St`, cuisine: 'x', website: null, hours,
      offers: ids.filter((id, i) => (i * 7 + (id % 3)) % places === p || (i * 5) % places === p).map((d) => ({ d, names: ['x'], price: '10' })),
    });
  }
  return data;
}
const data = families();
const NONE = { sameDishInAWeek: 0, cousinsInThreeDays: 0, placeInThreeDays: 0, cousinsInOneLunch: 0, placeTwiceInOneLunch: 0 };
const kinds = (days: readonly Day[]) => {
  const n = { familiar: 0, adjacent: 0, broader: 0 };
  for (const d of days) n[d.three[0].kind ?? 'broader'] += 1;
  return n;
};
const base: RankInput = { day: 'mon', minute: 735, liked: [10], tried: [], skip: [], penalties: {} };

describe('twenty weekdays on invented dishes', () => {
  it.each([[[10, 20, 30]], [[10, 20]], [[10, 20, 30, 40, 50]]])('with %j loved, keep every promise and the mix', (liked) => {
    const days = play(data, liked);
    expect(broken(data, days)).toEqual(NONE);
    const { familiar, adjacent, broader } = kinds(days);
    expect(broader).toBeGreaterThanOrEqual(3);
    expect(broader).toBeLessThanOrEqual(5);
    expect(Math.abs(familiar - adjacent)).toBeLessThanOrEqual(3);
  });

  it('lean on another loved dish each time', () => {
    const leaned = play(data, [10, 20, 30]).flatMap(({ three: [c] }) => (c.kind === 'broader' ? [] : [Math.floor(c.dishId / 10)]));
    expect(new Set(leaned)).toEqual(new Set([1, 2, 3]));
    leaned.slice(1).forEach((f, i) => expect(f).not.toBe(leaned[i]));
  });

  it('without a loved dish still change from day to day', () => {
    const days = play(data, []);
    expect(broken(data, days)).toEqual(NONE);
    expect(days[0].three[0].why).toMatch(/^Popular nearby/);
    expect(days[0].three[0].kind).toBeUndefined();
  });

  it('are the same every time they are worked out', () => {
    expect(play(data, [10, 20])).toEqual(play(data, [10, 20]));
  });

  it('a tiny area always has a pick: rests never remove a dish', () => {
    const one = { ...data, restaurants: [{ ...data.restaurants[0], offers: [{ d: 10, names: ['x'], price: null }] }] };
    for (const d of play(one, [10], 10)) expect(d.three.map((c) => c.dishId)).toEqual([10]);
  });
});

describe('the rules', () => {
  const turn = { date: '2027-01-04', before: [], lunches: 9 }; // a Monday that asks for a familiar pick
  const score = (d: number, more: Partial<RankInput> = {}) =>
    rankLunch(data, { ...base, turn, ...more }).candidates.find((c) => c.dishId === d)?.score ?? NaN;

  it('every week from Monday to Friday has two familiar, two adjacent and one broader', () => {
    for (let week = 0; week < 6; week += 1) {
      const five = [0, 1, 2, 3, 4].map((d) => kindFor(new Date(Date.UTC(2027, 0, 4 + week * 7 + d)).toISOString().slice(0, 10), 0, 9));
      expect([...five].sort()).toEqual(['adjacent', 'adjacent', 'broader', 'familiar', 'familiar']);
    }
    expect(kindFor('2025-06-02', 0, 9)).toBeDefined(); // before the plan's first Monday
  });

  it('Another asks for the next kind, and nothing broader comes before the third lunch', () => {
    expect([0, 1, 2, 3].map((n) => kindFor('2027-01-04', n, 9))).toEqual(['familiar', 'adjacent', 'broader', 'familiar']);
    expect([0, 1, 2].map((n) => kindFor('2027-01-04', n, 1))).toEqual(['familiar', 'adjacent', 'adjacent']);
    expect(['2027-01-05', '2027-01-06'].map((d) => kindFor(d, 0, 0))).toEqual(['familiar', 'familiar']); // the first one ever
  });

  it('close cousins and their restaurants rest for two lunch days, and a little on the third', () => {
    const past = (ago: number) => ({ turn: { ...turn, before: [{ ago, dishId: 11, restaurant: null }] } });
    expect(score(12, past(1)) / score(12)).toBeCloseTo(REST_FACTOR);
    expect(score(12, past(3)) / score(12)).toBeCloseTo(LIGHT_REST_FACTOR);
    expect(score(12, past(4))).toBeCloseTo(score(12));
    expect(score(14, past(1))).toBeCloseTo(score(14)); // a step away is no cousin
    const { restaurant } = rankLunch(data, { ...base, turn }).candidates[0];
    const at = (r: Partial<RankInput>) => rankLunch(data, { ...base, turn, ...r }).candidates.find((c) => c.restaurant === restaurant)?.score ?? NaN;
    expect(at({ turn: { ...turn, before: [{ ago: 2, dishId: 77, restaurant: restaurant.name }] } }) / at({})).toBeCloseTo(REST_FACTOR);
  });

  it('a dish of another kind than the day’s counts for less', () => {
    expect(score(80) / score(11)).toBeLessThan(OTHER_KIND * 1.5);
  });

  it('the pick in front is the first of the ranking, also after passes', () => {
    for (const skip of [[], ['11@Place 1'], ['11@Place 1', '14@Place 2']]) {
      const input = { ...base, turn, skip, penalties: Object.fromEntries(skip.map((k) => [k.split('@')[1], 1])) };
      expect(topPick(data, input)).toEqual(rankLunch(data, input).candidates[0]);
    }
  });

  it('reasons are true of the dish, whatever the day asked for', () => {
    const says = (d: number) => rankLunch(data, { ...base, turn }).candidates.find((c) => c.dishId === d);
    expect(says(10)?.why).toBe('One you already enjoy.');
    expect(says(11)?.why).toBe('Eats like Dish 10 noodle soup: both built on garlic, rice.');
    expect(says(14)?.why).toBe('A step from Dish 10 noodle soup: both built on garlic, rice.');
    expect(says(20)?.why).toBe('Something further out: not like the dishes you love.');
    const caption = (d: number, lunches = 1) => pickCaption(data, says(d)!, [10], lunches);
    expect(caption(11)).toBe('Eats like your dish 10 noodle soup: both built on garlic and rice.');
    expect(caption(14)).toBe('A step from your dish 10 noodle soup: both built on garlic and rice.');
    expect(caption(20)).toBe('Something further out. Invented.');
    expect(caption(20, 0)).toBe('Invented.');
    expect(pickClue(data, says(14)!, [10])).toBe('One clue: it’s a step from your dish 10 noodle soup.');
    expect(pickClue(data, says(20)!, [10])).toBe('One clue: it’s further out than the dishes you love.');
  });

  it('likeness counts whichever dish lists the other', () => {
    const oneWay = { ...data, nb: { 14: data.nb[14] } };
    expect(rankLunch(oneWay, { ...base, turn }).candidates.find((c) => c.dishId === 14)?.kind).toBe('adjacent');
    expect(eatsLike(oneWay, [10], 14)?.id).toBe(10);
  });
});

describe('the last lunches', () => {
  const WK = '2027-01-11#lunch'; // a Monday
  it('are counted in lunch days: a weekend is no rest', () => {
    const apart = (d: string) => lunchesApart(`${d}#lunch`, WK);
    expect(['2027-01-10', '2027-01-09', '2027-01-08', '2027-01-07', '2027-01-04', '2026-12-28'].map(apart)).toEqual([1, 1, 1, 2, 5, 10]);
    expect(lunchesApart('2027-01-08#lunch', '2027-01-09#lunch')).toBe(1);
    expect(lunchesApart(WK, WK)).toBe(0);
  });

  it('stay the same when saving today’s pick drops the picks too old to keep', () => {
    // Shown eight days ago, on a Saturday, which is only five lunch days before a Sunday.
    const shown = { '2027-01-02#lunch': ['11@Place 1'] };
    const sunday = '2027-01-10#lunch';
    const before = pastPicks(sunday, { shown, announced: { '2027-01-02#lunch': '11@Place 1' }, events: [] });
    const saved = addShown(shown, sunday, '20@Place 2');
    expect(saved).not.toHaveProperty('2027-01-02#lunch');
    expect(pastPicks(sunday, { shown: saved, announced: {}, events: [] })).toEqual(before);
  });

  it('come from what was shown, named, answered and eaten; a restaurant only when lunch was meant to be there', () => {
    const at = '2027-01-08#lunch';
    const events = [
      { id: eventIds.another(at, 0, 3, 'C'), at: '', type: 'response', windowKey: at, action: 'another', dishId: 3, restaurant: 'C' },
      { id: eventIds.go(at), at: '', type: 'response', windowKey: at, action: 'go', dishId: 4, restaurant: 'D' },
      { id: eventIds.confirm('2027-01-07#lunch'), at: '', type: 'confirm', windowKey: '2027-01-07#lunch', outcome: 'didnt_go', dishId: null, dishName: null, restaurant: 'E', isNew: false, firstPick: false },
    ] as NoshEvent[];
    const { before, lunches } = pastPicks(WK, { shown: { [at]: ['1@A', '3@C'], [WK]: ['9@Z'], '2026-12-01#lunch': ['8@Y'] }, announced: { [at]: '1@A' }, events });
    expect(lunches).toBe(2); // the one shown in December is too long ago to be kept
    expect(before).toEqual([
      { ago: 1, dishId: 1, restaurant: 'A' }, { ago: 1, dishId: 3, restaurant: null }, { ago: 1, dishId: 1, restaurant: 'A' },
      { ago: 1, dishId: 3, restaurant: null }, { ago: 1, dishId: 4, restaurant: 'D' },
    ]);
  });
});

it('a week of reminders names what Today would lead with, planned in one go', () => {
  const now = new Date(2027, 0, 4, 9);
  const reminder = { enabled: true, hour: 11, minute: 45 };
  const plan = planReminders({ reminder, now, data, seeds: [10, 20, 30], events: [] });
  const played = play(data, [10, 20, 30], 5).map(({ three: [c] }) => `${c.dishId}@${c.restaurant.name}`);
  expect(plan.map((p) => p.announced)).toEqual(played);
});

const FILE = process.env.NOSH_PILOT_DATA ?? path.join(__dirname, '../../../assets/pilot/data.json');
(existsSync(FILE) ? describe : describe.skip)('twenty weekdays on the private data', () => {
  const all = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as PilotData) : data;
  const first = dataIn(all, FIRST_AREA);
  const id = (name: string) => Number(Object.keys(all.dishes).find((k) => all.dishes[k].name === name));
  const SETS = [
    ['Pho bo', 'Tonkotsu ramen', 'Chicken tikka masala'], ['Chicken tikka masala'], ['Bibimbap', 'Nigiri sushi'],
    ['Mission burrito', 'Pizza Margherita', 'Pad thai', 'Cheeseburger'],
  ].filter((names) => names.every(id));

  it.each(SETS)('downtown San Mateo, loved: %s %s %s %s', (...names) => {
    const liked = names.filter((n) => typeof n === 'string').map(id);
    const days = play(first, liked);
    expect(broken(first, days)).toEqual(NONE);
    const { familiar, adjacent, broader } = kinds(days);
    // With one loved dish, or few restaurants, its cousins rest more often than the plan asks for them.
    const roomy = liked.length > 1 && first.restaurants.length > 40;
    expect(broader).toBeGreaterThanOrEqual(3);
    expect(broader).toBeLessThanOrEqual(roomy ? 5 : 10);
    expect(familiar).toBeGreaterThanOrEqual(roomy ? 6 : 3);
    expect(adjacent).toBeGreaterThanOrEqual(roomy ? 6 : 3);
    // What the days are called is what the dishes are.
    for (const { three: [c] } of days) {
      const most = Math.max(...liked.map((l) => alike(first, l, c.dishId)));
      expect(c.kind).toBe(most >= FAMILIAR_FROM ? 'familiar' : most >= ADJACENT_FROM ? 'adjacent' : 'broader');
      if (c.kind === 'broader') expect(c.dish.fam ?? 3).toBeLessThanOrEqual(2);
    }
  });

  it('every area that can be picked keeps to it almost always', () => {
    const liked = SETS[0].map(id);
    const areas = readyAreas(all).map((a) => dataIn(all, a.id));
    const total = { days: 0, dish: 0, cousins: 0, place: 0, lunch: 0 };
    for (const d of areas) {
      const days = play(d, liked);
      const b = broken(d, days);
      total.days += days.length;
      total.dish += b.sameDishInAWeek;
      total.cousins += b.cousinsInThreeDays;
      total.place += b.placeInThreeDays;
      total.lunch += b.cousinsInOneLunch;
    }
    if (process.env.NOSH_PRINT) console.info(`${JSON.stringify({ areas: areas.length, ...total })}\n`);
    for (const n of [total.dish, total.cousins, total.place, total.lunch]) expect(n / total.days).toBeLessThan(0.03);
  });

  it('the three of one lunch are never cousins', () => {
    for (const { three: [a, b, c] } of play(first, SETS[0].map(id))) expect(cousins(first, a.dishId, b.dishId) || cousins(first, b.dishId, c.dishId)).toBe(false);
  });
});
