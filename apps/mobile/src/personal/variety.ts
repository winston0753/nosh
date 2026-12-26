/**
 * What makes each day's picks point somewhere else (D076).  Pure and deterministic:
 * everything comes from the date, the loved dishes and the last lunches.
 *
 * - Every lunch has a kind.  Monday to Friday always has two familiar picks (a loved
 *   dish, or one very much like it), two adjacent ones (a step away) and one broader
 *   one (like none of them).
 * - Every lunch leans on one loved dish, the one not leaned on for longest.
 * - Dishes much like those of the last lunches rest, and so do their restaurants.
 * - Another moves on: to the next kind and the next loved dish, away from the dishes,
 *   the map region and the restaurant already passed.
 *
 * Every rule multiplies a score.  None removes a dish, so a small area still has a pick.
 */

import { hash } from './hash';
import { regionOf, type RegionName } from './map/regions';
import { daysBetween, type PastPick } from './recent';
import type { Dish, PilotData } from './types';

export type Kind = 'familiar' | 'adjacent' | 'broader';

/**
 * The likeness bands, from the data for the whole Bay Area.  Of 0.4 and more, a well-known
 * dish has about four, all of its own family; from 0.2, where the map draws a road, about
 * forty.  Below that nothing connects two dishes that a person would name.
 */
export const FAMILIAR_FROM = 0.4;
export const ADJACENT_FROM = 0.2;
/** Two dishes this alike are close cousins: shrimp and lamb tikka masala, pho and hu tieu. */
export const COUSIN_FROM = 0.3;

/** A dish of another kind than the lunch's. */
export const OTHER_KIND = 0.35;
/** A dish that is not near the loved dish the lunch leans on. */
export const OTHER_ANCHOR = 0.5;
/** Where a loved dish itself starts; one like it starts at 0.7. */
export const LOVED_ITSELF = 0.6;
/** Close cousins, and restaurants, of the last two lunch days, and of the one before. */
export const REST_FACTOR = 0.2;
export const LIGHT_REST_FACTOR = 0.6;
export const REST_LUNCHES = 2;
/** The dish itself for the whole five lunch days, on top of the half of D055. */
export const SAME_DISH = 0.4;
/** After Another: a close cousin of a passed dish, its map region, its restaurant. */
export const PASSED_COUSIN = 0.1;
export const PASSED_REGION = 0.6;
export const PASSED_PLACE = 0.3;
/** A broader pick should still be a dish people know: by familiarity 1 to 5. */
const KNOWN = [1, 1, 0.8, 0.35, 0.15, 0.15];
/** No broader pick before this many lunches (D064), and the very first one is familiar. */
export const LUNCHES_BEFORE_BROADER = 2;

/** Two weeks from Monday to Sunday, so that it is not always the same weekday. */
const PLAN: readonly Kind[] = [
  'familiar', 'adjacent', 'broader', 'familiar', 'adjacent', 'adjacent', 'familiar',
  'adjacent', 'familiar', 'adjacent', 'broader', 'familiar', 'adjacent', 'familiar',
];
const KINDS: readonly Kind[] = ['familiar', 'adjacent', 'broader'];
/** A Monday at the start of `PLAN`. */
const MONDAY = '2026-01-05';

const mod = (n: number, by: number) => ((n % by) + by) % by;

/** The kind of a lunch's first pick, or of the one after so many Anothers. */
export function kindFor(date: string, passes: number, lunches: number): Kind {
  const first = lunches === 0 ? 'familiar' : PLAN[mod(daysBetween(MONDAY, date), PLAN.length)];
  const kind = KINDS[(KINDS.indexOf(first) + passes) % KINDS.length];
  return kind === 'broader' && lunches < LUNCHES_BEFORE_BROADER ? 'adjacent' : kind;
}

/** What a lunch is ranked with besides taste: its date, and the lunches before it. */
export interface Turn {
  /** "YYYY-MM-DD". */
  date: string;
  before: readonly PastPick[];
  /** How many lunches there were before this one. */
  lunches: number;
}

export interface Likeness {
  score: number;
  /** What the two dishes share, in words. */
  shared: string;
}

type Lists = PilotData['nb'];
/** Each dish's own list, by dish, made when first asked for and kept as long as the data. */
const listed = new WeakMap<Lists, Map<number, Map<number, Likeness>>>();
const NOTHING: Likeness = { score: 0, shared: '' };

function listOf(nb: Lists, id: number): Map<number, Likeness> {
  const all = listed.get(nb) ?? new Map<number, Map<number, Likeness>>();
  if (!all.size) listed.set(nb, all);
  const had = all.get(id);
  if (had) return had;
  const mine = new Map((nb[id] ?? []).map(([other, score, shared]) => [other, { score, shared }]));
  all.set(id, mine);
  return mine;
}

/** How much two dishes are alike, whichever of them lists the other; a dish is wholly like itself. */
export function likeness(nb: Lists, a: number, b: number): Likeness {
  if (a === b) return { score: 1, shared: '' };
  const there = listOf(nb, a).get(b) ?? NOTHING;
  const back = listOf(nb, b).get(a) ?? NOTHING;
  return back.score > there.score ? back : there;
}

const regions = new WeakMap<Dish, RegionName>();
/** `regionOf` reads the dish's words again each time. */
function regionFor(id: number, dish: Dish): RegionName {
  const region = regions.get(dish) ?? regionOf(id, dish);
  regions.set(dish, region);
  return region;
}

export interface Fit {
  score: number;
  /** Null while no dish is loved: then there is nothing to be near to. */
  kind: Kind | null;
  /** The loved dish it is most like; null for a loved dish itself and a broader one. */
  like: { id: number; shared: string } | null;
}

interface Input {
  data: PilotData;
  liked: readonly number[];
  /** The dishes passed at this lunch. */
  passed: readonly number[];
  /** The restaurants they were at. */
  passedPlaces: ReadonlySet<string>;
  /** The dishes that can be suggested. */
  ids: ReadonlySet<number>;
  turn: Turn;
}

/** Each dish and restaurant once, at its last lunch: a day that was shown, named and eaten says the same thing three times. */
function newest(before: readonly PastPick[]): PastPick[] {
  const out = new Map<string, PastPick>();
  for (const p of before) {
    const key = `${p.dishId}@${p.restaurant ?? ''}`;
    if (p.ago < (out.get(key)?.ago ?? Infinity)) out.set(key, p);
  }
  return [...out.values()];
}

/** How long a rest holds a dish or restaurant back. */
const rest = (ago: number) => (ago <= REST_LUNCHES ? REST_FACTOR : ago === REST_LUNCHES + 1 ? LIGHT_REST_FACTOR : 1);

interface Sorted {
  kind: Kind;
  /** The loved dish it is most like, itself included; earlier ones win ties. */
  best: number | null;
  /** How much like it. */
  score: number;
  /** What the last lunches leave of its score. */
  rested: number;
  /** From 0 to 1, another number each day: a different few come forward. */
  luck: number;
}

/**
 * How each dish stands to the loved dishes and the last lunches.  Kept with the `turn`,
 * because the three picks of a lunch are found one after another with the same one.
 */
const sorters = new WeakMap<Turn, { nb: Lists; liked: readonly number[]; sort: (id: number) => Sorted }>();

function sorter(nb: Lists, liked: readonly number[], turn: Turn): (id: number) => Sorted {
  const kept = sorters.get(turn);
  if (kept && kept.nb === nb && kept.liked === liked) return kept.sort;
  const loved = liked.map((id) => ({ id, list: listOf(nb, id) }));
  const past = newest(turn.before).map((p) => ({ id: p.dishId, ago: p.ago, list: listOf(nb, p.dishId) }));
  const known = new Map<number, Sorted>();
  const sort = (id: number): Sorted => {
    const had = known.get(id);
    if (had) return had;
    const mine = listOf(nb, id);
    // `likeness`, with the lists already at hand: this runs for every dish and every loved one.
    const to = (other: { id: number; list: ReadonlyMap<number, Likeness> }) =>
      other.id === id ? 1 : Math.max(mine.get(other.id)?.score ?? 0, other.list.get(id)?.score ?? 0);
    let best: number | null = null;
    let score = 0;
    for (const l of loved) {
      const s = to(l);
      if (s > score) {
        best = l.id;
        score = s;
      }
    }
    let rested = 1;
    for (const p of past) {
      if (p.id === id) rested = Math.min(rested, SAME_DISH, rest(p.ago));
      else if (to(p) >= COUSIN_FROM) rested = Math.min(rested, rest(p.ago));
    }
    const kind: Kind = score >= FAMILIAR_FROM ? 'familiar' : score >= ADJACENT_FROM ? 'adjacent' : 'broader';
    const out = { kind, best, score, rested, luck: (hash(id, turn.date) % 1000) / 1000 };
    known.set(id, out);
    return out;
  };
  sorters.set(turn, { nb, liked, sort });
  return sort;
}

/** The loved dish this pick leans on: the one not leaned on for longest that has a dish of this kind here. */
function anchorFor({ data: { nb }, liked, passed, ids, turn }: Input, kind: Kind, sort: (id: number) => Sorted): number | null {
  if (kind === 'broader' || !liked.length) return null;
  const leanedOn = (l: number) =>
    Math.min(Infinity, ...turn.before.filter((p) => likeness(nb, l, p.dishId).score >= ADJACENT_FROM).map((p) => p.ago));
  const start = mod(daysBetween(MONDAY, turn.date), liked.length);
  const order = liked
    .map((id, i) => ({ id, ago: leanedOn(id), turn: mod(i - start, liked.length) }))
    .sort((a, b) => (a.ago === b.ago ? a.turn - b.turn : b.ago - a.ago));
  const ofKind = [...ids].filter((id) => sort(id).kind === kind);
  const usable: typeof order = [];
  for (const l of order) {
    if (usable.length > passed.length) break; // no need to look at the rest
    if (ofKind.some((d) => likeness(nb, d, l.id).score >= ADJACENT_FROM)) usable.push(l);
  }
  return usable.length ? usable[passed.length % usable.length].id : null;
}

/** How well each dish and each restaurant suits this lunch. */
export function fitsFor(input: Input): { dish: (id: number) => Fit; place: (name: string) => number } {
  const { data, liked, passed, passedPlaces, turn } = input;
  const { nb } = data;
  const sort = sorter(nb, liked, turn);
  const kind = kindFor(turn.date, passed.length, turn.lunches);
  const anchor = anchorFor(input, kind, sort);
  const passedRegions = new Set(passed.flatMap((id) => (data.dishes[id] ? [regionFor(id, data.dishes[id])] : [])));

  const fits = new Map<number, Fit>();
  const dish = (id: number): Fit => {
    const known = fits.get(id);
    if (known) return known;
    const { kind: mine, best, score: like, rested, luck } = sort(id);
    const d = data.dishes[id];
    let score: number;
    if (mine === 'broader') {
      score = KNOWN[Math.min(5, d.fam ?? 3)] * (0.7 + 0.3 * luck);
    } else {
      const depth = mine === 'familiar' ? (like - FAMILIAR_FROM) / (1 - FAMILIAR_FROM) : (like - ADJACENT_FROM) / (FAMILIAR_FROM - ADJACENT_FROM);
      // A loved dish itself comes after its cousins: the user knows it already.
      score = best === id ? LOVED_ITSELF + 0.1 * luck : 0.7 + 0.2 * depth + 0.1 * luck;
    }
    if (liked.length && mine !== kind) score *= OTHER_KIND;
    if (anchor !== null && likeness(nb, id, anchor).score < ADJACENT_FROM) score *= OTHER_ANCHOR;
    score *= rested;
    if (passed.some((p) => likeness(nb, id, p).score >= COUSIN_FROM)) score *= PASSED_COUSIN;
    if (passedRegions.size && passedRegions.has(regionFor(id, d))) score *= PASSED_REGION;
    const fit: Fit = {
      score,
      kind: liked.length ? mine : null,
      like: mine === 'broader' || best === null || best === id ? null : { id: best, shared: likeness(nb, id, best).shared },
    };
    fits.set(id, fit);
    return fit;
  };

  const places = new Map<string, number>();
  for (const p of turn.before) if (p.restaurant !== null) places.set(p.restaurant, Math.min(places.get(p.restaurant) ?? 1, rest(p.ago)));
  return { dish, place: (name) => (places.get(name) ?? 1) * (passedPlaces.has(name) ? PASSED_PLACE : 1) };
}
