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

interface Rules {
  atlas: Atlas;
  history: MapHistory;
  picks: readonly number[];
  dayKey: string;
  rank: ReadonlyMap<number, number>;
  /** Tried dishes that have a place on the map, and the regions they are in. */
  eatenIn: ReadonlySet<RegionName>;
  /** A different number for every dish each day, worked out once: scoring runs thousands of times. */
  turn: ReadonlyMap<number, number>;
}

function linkToTried(r: Rules, id: number): number {
  let best = 0;
  for (const t of r.rank.keys()) best = Math.max(best, r.atlas.likeness(id, t));
  return best;
}

/** How good a set of towns is.  The weights only encode the order of the rules above. */
function score(towns: readonly Place[], r: Rules, links: (id: number) => number): number {
  let total = 0;
  let tried = 0;
  let wild = 0;
  const untriedIn = new Set<RegionName>();
  const triedIn = new Set<RegionName>();
  const here = towns.filter((t) => r.rank.has(t.dishId));
  for (const t of towns) {
    const pick = r.picks.indexOf(t.dishId);
    if (pick === 0) total += 1_000_000;
    else if (pick > 0) total += 4_000 - pick * 200;
    const order = r.rank.get(t.dishId);
    if (order !== undefined) {
      tried += 1;
      triedIn.add(t.region);
      if (t.dishId === r.history.last) total += 1_500;
      total += Math.max(0, 200 - order * 10);
      continue;
    }
    untriedIn.add(t.region);
    const link = links(t.dishId);
    if (link === 0) wild += 1;
    // A next step is best when the dish it follows is on the map too.
    const near = Math.max(0, ...here.map((h) => r.atlas.likeness(h.dishId, t.dishId)));
    total += near * 1_100 + link * 100 + (5 - t.fam) * 10;
    // A different few come forward each day.
    total += r.turn.get(t.dishId) ?? 0;
  }
  for (const region of REGION_NAMES) {
    if (!untriedIn.has(region)) total -= 100_000;
    if (r.eatenIn.has(region) && !triedIn.has(region)) total -= 2_500;
  }
  total -= 1_800 * Math.abs(Math.min(TRIED_TOWNS, r.rank.size) - tried);
  // With nothing tried yet every town would be a wild card.
  if (r.rank.size > 0) total -= 1_200 * Math.abs(1 - wild);
  return total;
}

const missingRegion = (towns: readonly Place[], r: Rules) =>
  REGION_NAMES.some((region) => !towns.some((t) => t.region === region && !r.rank.has(t.dishId)));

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
  const rules: Rules = {
    atlas,
    history,
    picks: picks.filter((id) => atlas.places.has(id)),
    dayKey,
    rank,
    eatenIn: new Set(known.map((id) => (atlas.places.get(id) as Place).region)),
    turn: new Map([...atlas.places.keys()].map((id) => [id, hash(id, dayKey) % 260])),
  };
  const linkCache = new Map<number, number>();
  const links = (id: number) => {
    let v = linkCache.get(id);
    if (v === undefined) linkCache.set(id, (v = linkToTried(rules, id)));
    return v;
  };
  const pool = [...atlas.places.values()]
    .filter((p) => p.lunch || rank.has(p.dishId) || rules.picks.includes(p.dishId))
    .sort((a, b) => a.dishId - b.dishId);

  // The last map, without dishes that have left the data.
  const seen = new Set<string>();
  let towns: Place[] = [];
  for (const id of previousSet?.towns ?? []) {
    const p = atlas.places.get(id);
    if (p && !seen.has(p.id) && towns.length < TOWNS) {
      seen.add(p.id);
      towns.push(p);
    }
  }
  const size = Math.min(TOWNS, new Set(pool.map((p) => p.id)).size);

  /** The best map one arrival away: into the arrival's own spot, or an empty one while another town leaves. */
  const step = (current: Place[], arrivals: readonly Place[], must = false): Place[] => {
    let best = current;
    let bestScore = must || current.length < size ? -Infinity : score(current, rules, links);
    const shown = new Set(current.map((t) => t.dishId));
    for (const p of arrivals) {
      if (shown.has(p.dishId)) continue;
      const holder = current.findIndex((t) => t.id === p.id);
      const options: Place[][] =
        holder >= 0
          ? current.length < size
            ? [] // fill empty spots first
            : [current.map((t, i) => (i === holder ? p : t))]
          : current.length < size
            ? [[...current, p]]
            : current.map((_, i) => current.map((t, k) => (k === i ? p : t)));
      for (const option of options) {
        const s = score(option, rules, links);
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
  const first = rules.picks[0];
  if (previousSet?.dayKey === dayKey) {
    if (first !== undefined) towns = step(towns, pool.filter((p) => p.dishId === first));
  } else {
    // A first map may improve until it settles; a later one gets MAX_SWAPS changes,
    // and more only while a region has no untried town.
    const limit = previousSet ? MAX_SWAPS : 60;
    for (let i = 0; i < limit || (i < 60 && missingRegion(towns, rules)); i += 1) {
      const next = step(towns, pool);
      if (next === towns) break;
      towns = next;
    }
  }
  const eaten = justEaten === null ? undefined : atlas.places.get(justEaten);
  if (eaten && !towns.some((t) => t.dishId === justEaten || (t.id === eaten.id && t.dishId === first)))
    towns = step(towns, [eaten], true);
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
