/** The flavor map: regions, permanent places, the day's 13 towns and the roads.  Invented data only. */

import { idsIn, mapFixture } from '../__fixtures__/mapFixture';
import { memoryStorage, type NoshEvent } from '../events';
import { buildAtlas, hash, placeOf, SPOTS } from '../map/atlas';
import {
  loadDaySet,
  MAP_KEY,
  mapHistory,
  MAX_SWAPS,
  parseDaySet,
  sameDaySet,
  selectDayMap,
  TOWNS,
  TRIED_TOWNS,
  type DaySet,
  type MapHistory,
} from '../map/mapDay';
import { REGION_NAMES, regionOf, type RegionName } from '../map/regions';
import { dayRoads, dayTowns, route } from '../map/roads';
import type { Dish } from '../types';

const atlas = buildAtlas(mapFixture);
const NEW: MapHistory = { tried: [], loved: [], last: null };
const history = (tried: number[], loved: number[] = []): MapHistory => ({
  tried,
  loved,
  last: tried[0] ?? null,
});
const day = (n: number) => `2026-03-${String(n).padStart(2, '0')}#lunch`;
const region = (id: number) => atlas.places.get(id)?.region as RegionName;

function check(set: DaySet, h: MapHistory) {
  expect(set.towns).toHaveLength(TOWNS);
  expect(new Set(set.towns.map((id) => atlas.places.get(id)?.id)).size).toBe(TOWNS); // no two on one spot
  const untried = new Set(set.towns.filter((id) => !h.tried.includes(id)).map(region));
  expect([...untried].sort()).toEqual([...REGION_NAMES].sort());
}

describe('regions', () => {
  const dish = (name: string, desc: string, country = 'X'): Dish =>
    ({ name, desc, country, role: 'main', meal: 'either', fam: 1 }) as Dish;
  it.each<[RegionName, Dish]>([
    ['Broth', dish('Beef noodle soup', 'A chili broth.')],
    ['Bright and sour', dish('Rainbow roll', 'Raw fish on rice.')],
    ['Curry and comfort', dish('Green curry', 'With spicy basil.')],
    ['Curry and comfort', dish('Macaroni', 'Pasta and cheese.')],
    ['Chile and salsa', dish('Carne asada', 'Grilled beef.', 'Mexico')],
    ['Char and grill', dish('Lamb plate', 'Spit-roasted, with pickles.')],
    ['Bright and sour', dish('Papaya salad', 'Pounded.')],
  ])('%s: %o', (expected, d) => {
    expect(regionOf(999_999, d)).toBe(expected);
  });

  it('puts every invented dish where it belongs', () => {
    for (const r of REGION_NAMES) for (const id of idsIn(r)) expect(region(id)).toBe(r);
  });
});

describe('places', () => {
  it('depend on the dish alone, so a new data build moves nothing', () => {
    const fewer = buildAtlas({
      ...mapFixture,
      dishes: { '30': mapFixture.dishes['30'] },
      nb: {},
    });
    expect(fewer.places.get(30)).toMatchObject({
      x: atlas.places.get(30)?.x,
      y: atlas.places.get(30)?.y,
    });
  });

  it('never change between app versions: these values are frozen', () => {
    expect([1, 2, 60, 5_000].map((id) => hash(id))).toMatchInlineSnapshot(`
     [
       4268970989,
       110365258,
       3054424672,
       2833488494,
     ]
    `);
    expect(REGION_NAMES.map((r) => placeOf(60, r).id)).toMatchInlineSnapshot(`
     [
       "B1",
       "C2",
       "S2",
       "G1",
       "H1",
     ]
    `);
  });

  it('use every spot', () => {
    expect(new Set([...atlas.places.values()].map((p) => p.id)).size).toBe(SPOTS.length);
  });
});

describe('the day’s 13 towns', () => {
  it('for a brand-new user: 13 to discover, every region, the first pick among them', () => {
    const set = selectDayMap(atlas, NEW, [30, 60, 100], day(1), null);
    check(set, NEW);
    expect(set.towns).toContain(30);
  });

  it('for someone with one lunch: that town, and the rest to discover', () => {
    const h = history([30]);
    const set = selectDayMap(atlas, h, [60], day(1), null);
    check(set, h);
    expect(set.towns).toEqual(expect.arrayContaining([30, 60]));
  });

  it('with a long history: six you know including the last lunch, and one wild card', () => {
    const h = history(
      Array.from({ length: 40 }, (_, i) => 1 + ((i * 7) % 120)),
      [8, 15],
    );
    const set = selectDayMap(atlas, h, [], day(1), null);
    check(set, h);
    const tried = set.towns.filter((id) => h.tried.includes(id));
    expect(tried).toHaveLength(TRIED_TOWNS);
    expect(tried).toContain(h.last);
    const wild = set.towns.filter((id) => !h.tried.includes(id) && h.tried.every((t) => atlas.likeness(id, t) === 0));
    expect(wild).toHaveLength(1);
  });

  it('when two picks share a spot, the first one is on the map', () => {
    const [a, b] = idsIn('Broth').filter((id, _, all) => atlas.places.get(id)?.id === atlas.places.get(all[0])?.id);
    const set = selectDayMap(atlas, NEW, [b, a], day(1), null);
    expect(set.towns).toContain(b);
    expect(set.towns).not.toContain(a);
  });

  it('gives the same answer every time', () => {
    const h = history([30, 60, 90]);
    expect(selectDayMap(atlas, h, [5], day(1), null)).toEqual(selectDayMap(atlas, h, [5], day(1), null));
  });

  it('over 25 days with a lunch each day, at most three towns leave and three arrive', () => {
    const eaten: number[] = [];
    let previous: DaySet | null = null;
    let changes = 0;
    for (let d = 1; d <= 25; d += 1) {
      const h = history([...eaten].reverse());
      const picks = [1 + ((d * 31) % 120), 1 + ((d * 47) % 120), 1 + ((d * 83) % 120)];
      const set: DaySet = selectDayMap(atlas, h, picks, day(d), previous);
      check(set, h);
      expect(set.towns).toContain(picks[0]);
      if (previous) {
        const before: number[] = previous.towns;
        const arrived = set.towns.filter((id) => !before.includes(id)).length;
        expect(arrived).toBeLessThanOrEqual(MAX_SWAPS);
        changes += arrived;
      }
      previous = set;
      eaten.push(picks[d % 3]);
    }
    expect(changes).toBeGreaterThan(24); // it does change
  });

  it('stays still within a day: eating a dish only colors it in', () => {
    const before = selectDayMap(atlas, history([60]), [30], day(1), null);
    const after = selectDayMap(atlas, history([30, 60]), [30], day(1), before);
    expect(after).toEqual(before);
  });

  it('lets a new first pick in on the same day, in place of one other town', () => {
    const before = selectDayMap(atlas, NEW, [30], day(1), null);
    const late = idsIn('Chile and salsa').find((id) => !before.towns.includes(id)) as number;
    const after = selectDayMap(atlas, NEW, [late], day(1), before);
    expect(after.towns).toContain(late);
    expect(after.towns.filter((id) => !before.towns.includes(id))).toEqual([late]);
  });

  it('forgets towns that a new data build no longer has', () => {
    const set = selectDayMap(atlas, NEW, [], day(2), {
      dayKey: day(1),
      towns: [30, 999, 60],
    });
    check(set, NEW);
    expect(set.towns).not.toContain(999);
  });

  it('works with fewer dishes than spots, or with none', () => {
    const small = buildAtlas({
      ...mapFixture,
      dishes: { '1': mapFixture.dishes['1'], '60': mapFixture.dishes['60'] },
    });
    expect(selectDayMap(small, NEW, [], day(1), null).towns.sort()).toEqual([1, 60]);
    const none = buildAtlas({ ...mapFixture, dishes: {}, restaurants: [] });
    expect(selectDayMap(none, NEW, [5], day(1), null).towns).toEqual([]);
  });
});

describe('what the map remembers', () => {
  const ate = (key: string, dishId: number | null, enjoyed?: boolean): NoshEvent[] => [
    {
      id: `${key}:confirm`,
      at: `${key.slice(0, 10)}T21:00:00.000Z`,
      windowKey: key,
      type: 'confirm',
      outcome: 'ate_other',
      dishId,
      dishName: 'x',
      restaurant: 'Everything',
      isNew: true,
      firstPick: false,
    },
    ...(enjoyed === undefined
      ? []
      : [
          {
            id: `${key}:enjoy`,
            at: `${key.slice(0, 10)}T21:01:00.000Z`,
            windowKey: key,
            type: 'enjoy' as const,
            enjoyed,
          },
        ]),
  ];

  it('the newest lunch first, then loved dishes, then the rest; a dish typed by hand has no town', () => {
    const h = mapHistory([...ate(day(1), 5), ...ate(day(2), 6, true), ...ate(day(3), 7), ...ate(day(4), null)], [30]);
    expect(h).toEqual({ tried: [7, 30, 6, 5], loved: [30, 6], last: 7 });
    expect(mapHistory([], [])).toEqual(NEW);
  });

  it('keeps one set under its own key and survives damage', async () => {
    const set = { dayKey: day(1), towns: [1, 2] };
    expect(await loadDaySet(memoryStorage({ [MAP_KEY]: JSON.stringify(set) }))).toEqual(set);
    for (const bad of [null, '', 'nope', 'null', '{"dayKey":1,"towns":[]}', '{"dayKey":"x"}'])
      expect(parseDaySet(bad)).toBeNull();
    expect(parseDaySet('{"dayKey":"x","towns":[1,"2",null]}')).toEqual({
      dayKey: 'x',
      towns: [1],
    });
    expect(sameDaySet(set, { ...set, towns: [1, 2] })).toBe(true);
    expect(sameDaySet(set, { ...set, towns: [2, 1] })).toBe(false);
    expect(sameDaySet(null, set)).toBe(false);
  });
});

describe('roads', () => {
  it('are solid between two tried dishes, dotted to a new one, and absent between two new ones', () => {
    // Three curries alike in a chain, on spots of their own; two are eaten.
    const [a, b, c] = idsIn('Curry and comfort')
      .map((id) => [id, id + 1, id + 2])
      .find((ids) => {
        const spots = ids.map((id) => atlas.places.get(id));
        return spots.every((p) => p?.region === 'Curry and comfort') && new Set(spots.map((p) => p?.id)).size === 3;
      }) as number[];
    const h = history([a, b]);
    const towns = dayTowns(atlas, [a, b, c, ...idsIn('Broth').slice(0, 2)], h, []);
    const roads = dayRoads(atlas, towns);
    expect(roads.map((r) => r.solid).sort()).toEqual([false, true]);
    expect(roads.length).toBeGreaterThan(0);
    for (const r of roads) {
      const known = [r.a, r.b].filter((id) => h.tried.includes(id)).length;
      expect(known).toBeGreaterThan(0);
      expect(r.solid).toBe(known === 2);
      expect(atlas.likeness(r.a, r.b)).toBeGreaterThan(0);
    }
  });

  it('bend around a town in the way, and give up when they cannot', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 800, y: 0 };
    const between = { x: 400, y: 0 };
    expect(route(a, b, [])).toMatch(/^M0 0Q/);
    expect(route(a, b, [between])).not.toBe(route(a, b, []));
    const wall = [-300, -200, -100, 0, 100, 200, 300].map((y) => ({
      x: 400,
      y,
    }));
    expect(route(a, b, wall)).toBeNull();
  });
});
