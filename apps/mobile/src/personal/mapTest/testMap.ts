/**
 * Rough data for the map risk test (taste map milestone 0).  Throwaway: the real
 * regions, positions and daily choice come in milestone 1.
 *
 * Every pilot dish gets a region (keyword guess) and one of that region's fixed
 * spots.  A spot holds many dishes but shows one at a time.  There are 14 spots
 * and 13 towns a day, so one spot rests while three towns leave and three arrive.
 */

import type { Dish } from '../types';

export type RegionName =
  | 'Bright and sour'
  | 'Curry and comfort'
  | 'Broth'
  | 'Char and grill'
  | 'Chile and salsa';

type Point = readonly [number, number];

/** Map fill, text on it, shadow under a town, and the full-screen flood. */
export const REGIONS: Record<RegionName, { fill: string; ink: string; pool: string; flood: string }> = {
  'Bright and sour': { fill: '#cfe272', ink: '#3a470c', pool: '#93b52b', flood: '#bcd93c' },
  'Curry and comfort': { fill: '#ffd45c', ink: '#573a04', pool: '#e2a01a', flood: '#ffc42e' },
  Broth: { fill: '#7fcad3', ink: '#0a404b', pool: '#2f8d9b', flood: '#0a7688' },
  'Char and grill': { fill: '#efbd84', ink: '#623410', pool: '#cf8548', flood: '#e0a060' },
  'Chile and salsa': { fill: '#f59c7b', ink: '#6e1f0c', pool: '#d9562f', flood: '#cd3e20' },
};
export const REGION_NAMES = Object.keys(REGIONS) as RegionName[];

/** Mockup pixels (390 wide, country view) to map units. */
const at = (x: number, y: number): Point => [(x - 195) / 0.355 + 560, (y - 388) / 0.355 + 800];

export interface Spot {
  id: string;
  region: RegionName;
  x: number;
  y: number;
  /** In this test, "tried" belongs to the spot, so six towns are always tried. */
  tried: boolean;
}

const spot = (id: string, region: RegionName, x: number, y: number, tried = false): Spot => {
  const [wx, wy] = at(x, y);
  return { id, region, x: wx, y: wy, tried };
};

export const SPOTS: readonly Spot[] = [
  spot('B1', 'Bright and sour', 180, 268, true),
  spot('B2', 'Bright and sour', 105, 238),
  spot('B3', 'Bright and sour', 60, 326),
  spot('B4', 'Bright and sour', 66, 146),
  spot('C1', 'Curry and comfort', 303, 268, true),
  spot('C2', 'Curry and comfort', 236, 148, true),
  spot('C3', 'Curry and comfort', 322, 160),
  spot('S1', 'Broth', 212, 362, true),
  spot('S2', 'Broth', 232, 460, true),
  spot('S3', 'Broth', 316, 404),
  spot('G1', 'Char and grill', 132, 478, true),
  spot('G2', 'Char and grill', 58, 424),
  spot('H1', 'Chile and salsa', 98, 588),
  spot('H2', 'Chile and salsa', 226, 598),
];
const SPOT_BY_ID = Object.fromEntries(SPOTS.map((s) => [s.id, s]));

/** Roads between spots; the optional last point bends the road. */
const ROADS: readonly (readonly [string, string, Point?])[] = [
  ['B4', 'C2', at(152, 96)],
  ['C2', 'C3', at(278, 120)],
  ['C3', 'C1'],
  ['B1', 'S1'],
  ['C1', 'S1'],
  ['S1', 'S2'],
  ['S2', 'G1'],
  ['G1', 'G2'],
  ['G1', 'H1', at(150, 535)],
  ['B1', 'B2', at(150, 120)],
  ['B1', 'B3'],
  ['S1', 'S3', at(306, 312)],
];

export interface Road {
  a: string;
  b: string;
  /** Both ends tried: a solid orange road.  Otherwise dotted. */
  solid: boolean;
  path: string;
}

export const ROAD_LIST: readonly Road[] = ROADS.map(([a, b, bend]) => {
  const p = SPOT_BY_ID[a];
  const q = SPOT_BY_ID[b];
  const [cx, cy] = bend ?? [
    (p.x + q.x) / 2 - (q.y - p.y) * 0.12,
    (p.y + q.y) / 2 + (q.x - p.x) * 0.12,
  ];
  return { a, b, solid: p.tried && q.tried, path: `M${p.x} ${p.y}Q${cx} ${cy} ${q.x} ${q.y}` };
});

/** A smooth line through the points (Catmull-Rom as Béziers). */
function smooth(points: readonly Point[]): string {
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(i + 2, points.length - 1)];
    d +=
      `C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6}` +
      ` ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]} ${p2[1]}`;
  }
  return d;
}

const LO = -1500;
const HI = 2700;
const shape = (points: readonly (readonly [number, number])[], close: string) =>
  smooth(points.map(([x, y]) => at(x, y))) + close;

/** Painted back to front over the Char and grill ground; each closes far off screen. */
export const REGION_SHAPES: readonly { region: RegionName; path: string }[] = [
  {
    region: 'Curry and comfort',
    path: shape([[150, 40], [150, 330], [240, 345], [300, 344], [420, 338]], `H${HI}V${LO}H560Z`),
  },
  {
    region: 'Broth',
    path: shape(
      [[560, 330], [420, 326], [340, 334], [256, 316], [206, 318], [166, 330], [158, 385], [184, 430], [176, 500], [182, 560]],
      `H${HI}Z`,
    ),
  },
  {
    region: 'Bright and sour',
    path: shape(
      [[194, -40], [196, 40], [190, 200], [226, 258], [226, 306], [164, 328], [136, 384], [60, 392], [-200, 386]],
      `H${LO}V${LO}Z`,
    ),
  },
  {
    region: 'Chile and salsa',
    path: shape(
      [[-200, 528], [0, 534], [100, 536], [200, 528], [300, 536], [420, 520], [560, 524]],
      `H${HI}V3000H${LO}Z`,
    ),
  },
];

const labelAt = (region: RegionName, x: number, y: number) => {
  const [wx, wy] = at(x, y);
  return { region, x: wx, y: wy };
};
export const REGION_LABELS = [
  labelAt('Bright and sour', 146, 150),
  labelAt('Curry and comfort', 246, 218),
  labelAt('Broth', 334, 482),
  labelAt('Char and grill', 58, 500),
  labelAt('Chile and salsa', 334, 566),
];

/** First match wins; everything else is Curry and comfort. */
const RULES: readonly [RegionName, RegExp][] = [
  ['Chile and salsa', /taco|burrito|salsa|quesadilla|enchilada|\bmole\b|birria|nacho|mexico/i],
  ['Broth', /soup|ramen|\bpho\b|broth|stew|udon|hot pot|jjigae|congee/i],
  ['Char and grill', /grill|barbecue|\bbbq\b|kebab|skewer|teriyaki|bulgogi|steak|burger|gyro|roast/i],
  ['Bright and sour', /salad|ceviche|sour|lime|larb|poke|sushi|spring roll|thailand|vietnam|philippines/i],
];

export function guessRegion(dish: Dish): RegionName {
  const text = `${dish.name} ${dish.desc} ${dish.country}`;
  return RULES.find(([, re]) => re.test(text))?.[0] ?? 'Curry and comfort';
}

export interface TestDish {
  id: number;
  name: string;
}

export interface TestMap {
  total: number;
  regionCounts: Record<RegionName, number>;
  bySpot: Record<string, TestDish[]>;
}

/** Give every dish a region and a spot.  Painted dishes come first at each spot. */
export function buildTestMap(dishes: Record<string, Dish>, hasPicture: (id: number) => boolean): TestMap {
  const groups = Object.fromEntries(REGION_NAMES.map((r) => [r, [] as TestDish[]])) as Record<RegionName, TestDish[]>;
  for (const [key, dish] of Object.entries(dishes)) {
    groups[guessRegion(dish)].push({ id: Number(key), name: dish.name });
  }
  const spotsOf = (r: RegionName) => SPOTS.filter((s) => s.region === r);
  // Each spot needs two dishes to swap; a thin region borrows from the largest.
  for (const r of REGION_NAMES) {
    while (groups[r].length < spotsOf(r).length * 2) {
      const largest = REGION_NAMES.reduce((a, b) => (groups[b].length > groups[a].length ? b : a));
      if (largest === r) break;
      groups[r].push(groups[largest].pop() as TestDish);
    }
  }
  const bySpot: Record<string, TestDish[]> = {};
  for (const r of REGION_NAMES) {
    const spots = spotsOf(r);
    for (const s of spots) bySpot[s.id] = [];
    groups[r]
      .sort((a, b) => Number(hasPicture(b.id)) - Number(hasPicture(a.id)) || a.id - b.id)
      .forEach((dish, i) => bySpot[spots[i % spots.length].id].push(dish));
  }
  return {
    total: Object.keys(dishes).length,
    regionCounts: Object.fromEntries(REGION_NAMES.map((r) => [r, groups[r].length])) as Record<RegionName, number>,
    bySpot,
  };
}

export interface Town extends Spot {
  dishId: number;
  name: string;
}

export interface MapDay {
  towns: Town[];
  /** Spots of the three untried towns that Today flies between. */
  picks: string[];
}

const TRIED_TURN = SPOTS.filter((s) => s.tried).map((s) => s.id);
const UNTRIED_TURN = ['S3', 'G2', 'C3'];
/** The spot that rests; chosen so every region keeps an untried town. */
const REST_TURN = ['B4', 'H2', 'B3', 'H1', 'B2'];
const PICK_ORDER = ['S3', 'H1', 'B2', 'B3', 'G2', 'C3', 'B4', 'H2'];

/** The 13 towns on day `n`.  From one day to the next, three leave and three arrive. */
export function dayAt(map: TestMap, n: number, hasPicture: (id: number) => boolean): MapDay {
  const turn: Record<string, number> = {};
  const next = (id: string) => (turn[id] = (turn[id] ?? 0) + 1);
  for (let d = 0; d < n; d++) {
    next(TRIED_TURN[d % TRIED_TURN.length]);
    next(UNTRIED_TURN[d % UNTRIED_TURN.length]);
    next(REST_TURN[d % REST_TURN.length]);
  }
  const resting = REST_TURN[n % REST_TURN.length];
  const towns = SPOTS.filter((s) => s.id !== resting && map.bySpot[s.id].length > 0).map((s) => {
    const list = map.bySpot[s.id];
    const dish = list[(turn[s.id] ?? 0) % list.length];
    return { ...s, dishId: dish.id, name: dish.name };
  });
  const open = PICK_ORDER.flatMap((id) => towns.filter((t) => t.id === id));
  const picks = [...open.filter((t) => hasPicture(t.dishId)), ...open.filter((t) => !hasPicture(t.dishId))];
  return { towns, picks: picks.slice(0, 3).map((t) => t.id) };
}

/** The town under a tap at map point (x, y), or undefined. */
export function townAt(towns: readonly Town[], x: number, y: number, reach = 110): Town | undefined {
  let best: Town | undefined;
  let bestDistance = reach;
  for (const t of towns) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= bestDistance) {
      best = t;
      bestDistance = d;
    }
  }
  return best;
}
