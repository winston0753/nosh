/**
 * Which 13 towns are on the map today.  Pure: the caller passes in the history,
 * today's picks, the day and the last map, and gets the same answer every time.
 *
 * The rule (approved mockup, `plan-subset.md`):
 * - 6 towns you have tried: the last lunch, dishes you love, then the most
 *   recent, keeping one in every region you have eaten in.
 * - 7 you have not: today's new picks, next steps one road from a dish you have
 *   tried, and exactly one wild card with no road to any of them.
 * - Every region shows at least one untried town.
 * - From one day to the next at most three towns leave and three arrive.
 * - If you have tried fewer than six, untried towns fill the gap.
 *
 * When these clash: today's first pick wins, then the 13 in total, then the
 * untried town per region, then the limit of three.  Two dishes that share a
 * spot never show together, so a second pick can stay off the map (Today still
 * shows it), and a region with two spots shows at most one tried town.
 *
 * Within a day nothing moves: a dish you eat turns to color where it stands.
 * Only a new first pick, and a dish just eaten that was not on the map, can still come in.
 */

import { journal, tasteInputs, type KeyValueStorage, type NoshEvent } from '../events';
import { hash, SPOTS, type Atlas, type Place } from './atlas';
import { REGION_NAMES, type RegionName } from './regions';

export const TOWNS = 13;
export const TRIED_TOWNS = 6;
/** How many towns may leave, and arrive, from one day to the next. */
export const MAX_SWAPS = 3;

/** What the phone keeps, apart from the history the map is worked out from. */
export const MAP_KEY = 'nosh.personal.map.v1';

export interface MapHistory {
  /** Every dish eaten or loved, in the order they deserve a town. */
  tried: readonly number[];
  loved: readonly number[];
  /** The dish of the newest lunch, or null. */
  last: number | null;
}

/** One day's towns, by dish ID, for the lunch window they were chosen for. */
export interface DaySet {
  dayKey: string;
  towns: number[];
}

/** Loved dishes from onboarding count as tried: they are towns the user already knows. */
export function mapHistory(events: readonly NoshEvent[], seeds: readonly number[]): MapHistory {
  const loved = tasteInputs(seeds, events).liked;
  const eaten = journal(events).flatMap((j) => (j.dishId === null ? [] : [j.dishId])); // newest first
  const last = eaten[0] ?? null;
  return { tried: [...new Set([...eaten.slice(0, 1), ...loved, ...eaten])], loved, last };
}

/** A dish with everything `score` needs from it, worked out once: scoring runs thousands of times. */
interface Rated extends Place {
  /** One bit for each region. */
  bit: number;
  /** Its place among the tried dishes, or -1. */
  order: number;
  /** What it adds whatever else is on the map: as a pick, and as a tried dish. */
  own: number;
  /** Untried: the tried dishes it eats like, the best of those roads, and what it adds apart from them. */
  roads: ReadonlyMap<number, number> | undefined;
  link: number;
  familiar: number;
  /** A different number for every dish each day. */
  turn: number;
}

interface Rules {
  /** How many tried dishes have a place on the map, and the regions they are in, as bits. */
  tried: number;
  eatenIn: number;
}

const bitOf = (region: RegionName) => 1 << REGION_NAMES.indexOf(region);

/** How alike an untried dish eats to the tried one on the map that it follows best. */
function nearest(t: Rated, towns: readonly Rated[]): number {
  let near = 0;
  if (t.roads) for (const h of towns) if (h.order >= 0) near = Math.max(near, t.roads.get(h.dishId) ?? 0);
  return near;
}

/** How good a set of towns is.  The weights only encode the order of the rules above. */
function score(towns: readonly Rated[], r: Rules): number {
  let total = 0;
  let tried = 0;
  let wild = 0;
  let untriedIn = 0;
  let triedIn = 0;
  for (const t of towns) {
    total += t.own;
    if (t.order >= 0) {
      tried += 1;
      triedIn |= t.bit;
      continue;
    }
    untriedIn |= t.bit;
    if (!t.roads) wild += 1;
    // A next step is best when the dish it follows is on the map too.
    total += nearest(t, towns) * 1_100 + t.link * 100 + t.familiar;
    // A different few come forward each day.
    total += t.turn;
  }
  for (let bit = 1; bit < 1 << REGION_NAMES.length; bit <<= 1) {
    if (!(untriedIn & bit)) total -= 100_000;
    if (r.eatenIn & bit && !(triedIn & bit)) total -= 2_500;
  }
  total -= 1_800 * Math.abs(Math.min(TRIED_TOWNS, r.tried) - tried);
  // With nothing tried yet every town would be a wild card.
  if (r.tried > 0) total -= 1_200 * Math.abs(1 - wild);
  return total;
}

/**
 * The arrivals worth scoring.  Untried dishes for one spot, all with roads or all
 * without, change the rest of the map in the same way, so one that adds less at best
 * than another adds at least cannot win.  Far fewer are left, and the answer is the same.
 */
function contenders(arrivals: readonly Rated[], current: readonly Rated[]): Rated[] {
  const open = (p: Rated) => p.order < 0 && p.own === 0;
  const group = (p: Rated) => (p.roads ? `${p.id}+` : p.id);
  const least = (p: Rated) => p.link * 100 + p.familiar + p.turn;
  const sure = new Map<string, number>();
  for (const p of arrivals) if (open(p)) sure.set(group(p), Math.max(sure.get(group(p)) ?? 0, least(p)));
  // The dish it follows may be the one that leaves, so `nearest` is only the best case.
  return arrivals.filter((p) => !open(p) || least(p) + nearest(p, current) * 1_100 > (sure.get(group(p)) ?? 0) - 0.001);
}

const missingRegion = (towns: readonly Rated[]) =>
  REGION_NAMES.some((region) => !towns.some((t) => t.region === region && t.order < 0));

export function selectDayMap(
  atlas: Atlas,
  history: MapHistory,
  picks: readonly number[],
  dayKey: string,
  previousSet: DaySet | null,
  /** A lunch logged a moment ago: its town must be on the map, unless today's first pick has its spot. */
  justEaten: number | null = null,
): DaySet {
  const known = history.tried.filter((id) => atlas.places.has(id));
  const rank = new Map(known.map((id, i) => [id, i]));
  const wanted = picks.filter((id) => atlas.places.has(id));
  const roads = atlas.roadsTo(new Set(known));
  const rules: Rules = {
    tried: rank.size,
    eatenIn: known.reduce((bits, id) => bits | bitOf((atlas.places.get(id) as Place).region), 0),
  };
  const rate = (p: Place): Rated => {
    const order = rank.get(p.dishId) ?? -1;
    const pick = wanted.indexOf(p.dishId);
    const mine = order < 0 ? roads.get(p.dishId) : undefined;
    return {
      ...p,
      bit: bitOf(p.region),
      order,
      own:
        (pick === 0 ? 1_000_000 : pick > 0 ? 4_000 - pick * 200 : 0) +
        (order < 0 ? 0 : (p.dishId === history.last ? 1_500 : 0) + Math.max(0, 200 - order * 10)),
      roads: mine,
      link: mine ? Math.max(...mine.values()) : 0,
      familiar: (5 - p.fam) * 10,
      turn: hash(p.dishId, dayKey) % 260,
    };
  };
  const pool = [...atlas.places.values()]
    .filter((p) => p.lunch || rank.has(p.dishId) || wanted.includes(p.dishId))
    .sort((a, b) => a.dishId - b.dishId)
    .map(rate);
  const rated = new Map(pool.map((p) => [p.dishId, p]));

  // The last map, without dishes that have left the data, and untried ones that this area does not serve.
  const seen = new Set<string>();
  let towns: Rated[] = [];
  for (const id of previousSet?.towns ?? []) {
    const p = rated.get(id);
    if (p && !seen.has(p.id) && towns.length < TOWNS) {
      seen.add(p.id);
      towns.push(p);
    }
  }
  const size = Math.min(TOWNS, new Set(pool.map((p) => p.id)).size);

  /** The best map one arrival away: into the arrival's own spot, or an empty one while another town leaves. */
  const step = (current: Rated[], arrivals: readonly Rated[], must = false): Rated[] => {
    let best = current;
    let bestScore = must || current.length < size ? -Infinity : score(current, rules);
    const shown = new Set(current.map((t) => t.dishId));
    for (const p of contenders(arrivals.filter((a) => !shown.has(a.dishId)), current)) {
      const holder = current.findIndex((t) => t.id === p.id);
      const options: Rated[][] =
        holder >= 0
          ? current.length < size
            ? [] // fill empty spots first
            : [current.map((t, i) => (i === holder ? p : t))]
          : current.length < size
            ? [[...current, p]]
            : current.map((_, i) => current.map((t, k) => (k === i ? p : t)));
      for (const option of options) {
        const s = score(option, rules);
        if (s > bestScore) {
          best = option;
          bestScore = s;
        }
      }
    }
    return best;
  };

  while (towns.length < size) {
    const next = step(towns, pool);
    if (next === towns) break;
    towns = next;
  }
  const first = wanted[0];
  if (previousSet?.dayKey === dayKey) {
    if (first !== undefined) towns = step(towns, pool.filter((p) => p.dishId === first));
  } else {
    // A first map may improve until it settles; a later one gets MAX_SWAPS changes,
    // and more only while a region has no untried town.
    const limit = previousSet ? MAX_SWAPS : 60;
    for (let i = 0; i < limit || (i < 60 && missingRegion(towns)); i += 1) {
      const next = step(towns, pool);
      if (next === towns) break;
      towns = next;
    }
  }
  const eaten = justEaten === null ? undefined : atlas.places.get(justEaten);
  if (eaten && !towns.some((t) => t.dishId === justEaten || (t.id === eaten.id && t.dishId === first)))
    towns = step(towns, [rated.get(eaten.dishId) ?? rate(eaten)], true);
  const order = new Map(SPOTS.map((s, i) => [s.id, i]));
  towns.sort((a, b) => (order.get(a.id) as number) - (order.get(b.id) as number));
  return { dayKey, towns: towns.map((t) => t.dishId) };
}

export function parseDaySet(raw: string | null): DaySet | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<DaySet> | null;
    if (!v || typeof v.dayKey !== 'string' || !Array.isArray(v.towns)) return null;
    return { dayKey: v.dayKey, towns: v.towns.filter((x): x is number => typeof x === 'number') };
  } catch {
    return null;
  }
}

export const sameDaySet = (a: DaySet | null, b: DaySet) =>
  a !== null && a.dayKey === b.dayKey && a.towns.length === b.towns.length && a.towns.every((t, i) => t === b.towns[i]);

export async function loadDaySet(storage: KeyValueStorage): Promise<DaySet | null> {
  return parseDaySet(await storage.getItem(MAP_KEY));
}
