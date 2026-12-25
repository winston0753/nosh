/**
 * Where each name on the map goes, so that names never run into each other,
 * another town, a loved dish's pin or the edge of the map.  Sizes are in label
 * points: a name keeps its size on screen while the map around it is drawn
 * smaller on a small iPhone.
 *
 * A name belongs under its town.  When something is in the way it slides along,
 * and only then moves above or beside the town, never close under another town,
 * whose name it would seem to be.  It breaks into two lines before it is cut.  Region names have no box and may step aside a little.
 */

import { at, type MapPoint } from './atlas';
import type { Screen } from './camera';
import type { RegionName } from './regions';

/** A town's radius in map units. */
export const TOWN_RADIUS = 85;
/** A loved dish's pin: its tip from the town's middle in map units, and its drawn size against the label's. */
export const PIN_X = 62;
export const PIN_Y = -50;
export const PIN_SCALE = 0.7;
export const LINE = 14;
export const REGION_LINE = 15;
/** Space between a town and its label, and inside the label on each side. */
export const LABEL_TOP = 4;
export const LABEL_PAD = 6;
/** The orange dot in front of one of today's picks. */
export const DOT = 11;
export const labelHeight = (lines: number) => 6 + LINE * lines;

/** Label points to screen points: a small iPhone shows the map smaller, and its words shrink a little with it. */
export const wordScale = (screen: Screen) =>
  Math.min(1, 0.55 + (0.45 * (screen.mapBottom - screen.top)) / 574, screen.w / 375);

/** Where a region's name still reads as that region's: well inside its shape (`shapes.ts`). */
const HOMES: Record<RegionName, { from: MapPoint; to: MapPoint }> = {
  'Bright and sour': { from: at(-60, 0), to: at(190, 384) },
  'Curry and comfort': { from: at(206, 0), to: at(450, 334) },
  Broth: { from: at(186, 336), to: at(450, 522) },
  'Char and grill': { from: at(-60, 392), to: at(176, 528) },
  'Chile and salsa': { from: at(-60, 538), to: at(450, 800) },
};

/** The map point in the middle of the Map tab (`mapCamera`). */
const CENTER: MapPoint = { x: 560, y: 800 };
/** No line is wider than this, and none is cut shorter than the last of the others. */
const WIDEST = 164;
const CUT_WIDTHS = [WIDEST, 132, 112, 96, 84, 72, 60, 48];
const GAP = 3;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelTown extends MapPoint {
  name: string;
  loved: boolean;
  /** One of today's picks: its label has a dot. */
  pick: boolean;
}

export interface LabelRegion extends MapPoint {
  region: RegionName;
  /** The size of its words, with the count. */
  width: number;
  lines: number;
}

export interface LabelMap {
  towns: readonly LabelTown[];
  regions: readonly LabelRegion[];
  /** Their paths, each `M a Q bend b` (`roads.ts`). */
  roads: readonly string[];
  /** Label points per map unit on the Map tab. */
  scale: number;
  /** Half the width and height of the visible map, in label points. */
  half: { w: number; h: number };
  measure: (text: string) => number;
}

export interface PlacedLabel {
  lines: string[];
  /** The side of the town it hangs from: -1, 0 or 1 across and down. */
  side: MapPoint;
  /** Its box from that point of the town's edge, in label points. */
  box: Rect;
}

/** How far a region's name steps aside, in label points, and whether its count has room. */
export interface PlacedRegion extends MapPoint {
  count: boolean;
}

/** Where the names of the drawn map are, by dish ID. */
export type NamePlaces = ReadonlyMap<number, PlacedLabel>;

export interface Labels {
  towns: PlacedLabel[];
  regions: PlacedRegion[];
}

interface Option<T> {
  value: T;
  /** On the map, in label points from its middle. */
  rect: Rect;
  cost: number;
}

export const overlaps = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

const onMap = (p: MapPoint, scale: number): MapPoint => ({ x: (p.x - CENTER.x) * scale, y: (p.y - CENTER.y) * scale });

/** The space a town's pin takes, in label points from the middle of the map. */
export function pinRect(town: MapPoint, scale: number): Rect {
  const tip = onMap({ x: town.x + PIN_X, y: town.y + PIN_Y }, scale);
  // The pin is 34 by 44.5 on its own grid, with an outline of 3.
  return { x: tip.x - 18.5 * PIN_SCALE, y: tip.y - 46 * PIN_SCALE, w: 37 * PIN_SCALE, h: 47.5 * PIN_SCALE };
}

/** The space a region's words take. */
export function regionRect(region: LabelRegion, { x, y, count }: PlacedRegion, scale: number): Rect {
  const p = onMap(region, scale);
  const h = (region.lines - (count ? 0 : 1)) * REGION_LINE + 1;
  return { x: p.x + x - region.width / 2, y: p.y + y - 12, w: region.width, h };
}

/** The space a placed label takes. */
export function labelRect(town: MapPoint, { side, box }: PlacedLabel, scale: number): Rect {
  const p = onMap({ x: town.x + side.x * TOWN_RADIUS, y: town.y + side.y * TOWN_RADIUS }, scale);
  return { ...box, x: p.x + box.x, y: p.y + box.y };
}

function touchesTown(rect: Rect, town: MapPoint, r: number): boolean {
  const dx = town.x - Math.min(Math.max(town.x, rect.x), rect.x + rect.w);
  const dy = town.y - Math.min(Math.max(town.y, rect.y), rect.y + rect.h);
  return dx * dx + dy * dy < r * r;
}

/** Points along a road, for names to stay off where they can. */
function roadPoints(path: string, scale: number): MapPoint[] {
  const [ax, ay, cx, cy, bx, by] = (path.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  return Array.from({ length: 15 }, (_, i) => {
    const t = (i + 1) / 16;
    const u = 1 - t;
    return onMap({ x: u * u * ax + 2 * u * t * cx + t * t * bx, y: u * u * ay + 2 * u * t * cy + t * t * by }, scale);
  });
}

/** The ways to write a name, best first: whole on one line, whole on two and, only if asked, cut ever shorter. */
function writings(name: string, room: number, cut: boolean, measure: (text: string) => number) {
  const out: { lines: string[]; width: number; cost: number }[] = [];
  const add = (lines: string[], cost: number) => out.push({ lines, width: Math.max(...lines.map(measure)), cost });
  const words = name.split(' ');
  const whole = measure(name);
  if (whole <= room) add([name], Math.max(0, whole - 100) / 20);
  const splits = words
    .slice(1)
    .map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
    .map((lines) => ({ lines, width: Math.max(...lines.map(measure)) }))
    .filter((s) => s.width <= room)
    .sort((a, b) => a.width - b.width);
  if (splits.length) add(splits[0].lines, 3);
  // A name too long for two lines has to be cut; so must any other, once nothing else helps.
  for (const width of cut || out.length === 0 ? CUT_WIDTHS : []) {
    const lines = wrapName(name, 2, Math.min(width, room), measure);
    const kept = lines.join(' ').length - 1;
    if (lines[lines.length - 1].endsWith('…')) add(lines, CUT + CUT * (1 - kept / name.length));
  }
  return out;
}

/** Every place a town's name could go, with what it costs. */
function townOptions(town: LabelTown, cut: boolean, scale: number, measure: (text: string) => number): Option<PlacedLabel>[] {
  const dot = town.pick ? DOT : 0;
  const out: Option<PlacedLabel>[] = [];
  for (const { lines, width, cost } of writings(town.name, WIDEST - dot, cut, measure)) {
    const w = width + dot + 2 * LABEL_PAD;
    const h = labelHeight(lines.length);
    const add = (side: MapPoint, x: number, y: number, extra: number) => {
      const value = { lines, side, box: { x, y, w, h } };
      out.push({ value, rect: labelRect(town, value, scale), cost: cost + extra });
    };
    const slides = [0, 6, -6, 12, -12, 18, -18, 24, -24, 32, -32, 40, -40, 50, -50, 60, -60, 70, -70];
    // A corner may stay under the town, or just past its middle.
    for (const d of slides) if (Math.abs(d) <= w / 2 + 16) add({ x: 0, y: 1 }, d - w / 2, LABEL_TOP, Math.abs(d) / 8);
    for (const d of slides) if (Math.abs(d) <= w / 2 - 4) add({ x: 0, y: -1 }, d - w / 2, -LABEL_TOP - h, 30 + Math.abs(d) / 8);
    for (const d of [0, 8, -8, 14, -14]) {
      add({ x: 1, y: 0 }, LABEL_TOP, d - h / 2, 22 + Math.abs(d) / 8);
      add({ x: -1, y: 0 }, -LABEL_TOP - w, d - h / 2, 22 + Math.abs(d) / 8);
    }
  }
  return out;
}

/** How far a region's name may step aside. */
const ASIDE: MapPoint[] = Array.from({ length: 19 * 9 }, (_, i) => ({ x: ((i % 19) - 9) * 14, y: (Math.floor(i / 19) - 4) * 12 }));

/** How far a rectangle sticks out of another, at its worst side. */
const outside = (a: Rect, b: Rect) => Math.max(0, b.x - a.x, b.y - a.y, a.x + a.w - b.x - b.w, a.y + a.h - b.y - b.h);

/** The same answer every time for the same map: nothing here is random. */
export function placeLabels({ towns, regions, roads, scale, half, measure }: LabelMap): Labels {
  const r = TOWN_RADIUS * scale;
  const circles = towns.map((t) => ({ ...onMap(t, scale), r: r * (t.loved ? 1.06 : 1) }));
  const pins = towns.filter((t) => t.loved).map((t) => pinRect(t, scale));
  const dots = roads.flatMap((path) => roadPoints(path, scale));
  const screen = { x: 2 - half.w, y: -half.h, w: 2 * half.w - 4, h: 2 * half.h };
  /** Off the map, on a town or on a pin: worse than anything else, but still an answer. */
  const blocked = (rect: Rect, own: number) =>
    (outside(rect, screen) > 0 ? 1 : 0) +
    circles.filter((c, i) => i !== own && touchesTown(rect, c, c.r + 2)).length +
    pins.filter((p) => overlaps(rect, p, 1)).length;
  /** Closely under another town, or right against it: it would read as that town's name. */
  const misread = (rect: Rect, own: number) => {
    let cost = 0;
    circles.forEach((c, i) => {
      if (i === own) return;
      const under = rect.y > c.y && rect.x < c.x + 8 && rect.x + rect.w > c.x - 8;
      if (under && touchesTown(rect, c, c.r + 18)) cost += MISREAD;
      if (touchesTown(rect, c, c.r + 7)) cost += 15;
    });
    return cost;
  };
  const onRoads = (rect: Rect) => dots.filter((p) => touchesTown(rect, p, GAP)).length;
  const judge = <T>(options: Option<T>[], own: number, road: number) => {
    const free = options.filter((o) => blocked(o.rect, own) === 0);
    const left = free.length ? free : options.map((o) => ({ ...o, cost: o.cost + BLOCKED * blocked(o.rect, own) }));
    return left
      .map((o) => ({ ...o, cost: o.cost + road * onRoads(o.rect) + (own < 0 ? 0 : misread(o.rect, own)) }))
      .sort((a, b) => a.cost - b.cost);
  };

  const namesOf = (cut: boolean) => towns.map((t, i) => judge(townOptions(t, cut, scale, measure), i, 0.2));
  const areas = regions.map((region) => {
    const from = onMap(HOMES[region.region].from, scale);
    const to = onMap(HOMES[region.region].to, scale);
    const home = { x: from.x, y: from.y, w: to.x - from.x, h: to.y - from.y };
    const place = (value: PlacedRegion) => {
      const rect = regionRect(region, value, scale);
      const off = outside(rect, home);
      const extra = (value.count ? 0 : UNCOUNTED) + (off > 24 ? MISREAD : 0);
      return { value, rect, cost: Math.hypot(value.x, value.y) / 8 + 2 * off + extra };
    };
    const options = [true, false].flatMap((count) => ASIDE.map((by) => place({ ...by, count })));
    return judge(options, -1, 2);
  });
  let names = namesOf(false);
  let found = settle([...names, ...areas], POOR);
  // Rare: look into every place, however good it is already, and only then cut a name.
  if (found.price >= MISREAD) found = settle([...names, ...areas], 1);
  if (found.price >= MISREAD) {
    names = namesOf(true);
    found = settle([...names, ...areas], POOR);
  }
  const chosen = found.at;
  return {
    towns: names.map((options, i) => options[chosen[i]].value),
    regions: areas.map((options, i) => options[chosen[names.length + i]].value),
  };
}

const placed = new Map<string, Labels>();

/**
 * `placeLabels` for the drawn map, with the last few answers kept.  Every saved event
 * makes a new, mostly equal, list of towns, and working the names out again can hold up
 * the phone for a tenth of a second.  `measure` must always be for the same font.
 */
export function placeLabelsOnce(map: LabelMap): Labels {
  const { towns, regions, roads, scale, half } = map;
  const key = JSON.stringify([
    towns.map((t) => [t.x, t.y, t.name, t.loved, t.pick]),
    regions.map((r) => [r.region, r.x, r.y, r.width, r.lines]),
    roads, scale, half.w, half.h,
  ]);
  const labels = placed.get(key) ?? placeLabels(map);
  placed.delete(key); // to the back of the line
  placed.set(key, labels);
  if (placed.size > KEPT) placed.delete(placed.keys().next().value as string);
  return labels;
}

const KEPT = 4;

/** A cut name, and up to as much again for what it loses. */
const CUT = 200;
/** A region without its count: only when names would otherwise meet. */
const UNCOUNTED = 500;
/** A name by the wrong town, or in the wrong region.  Worse than a cut name: it would tell the user something wrong. */
const MISREAD = 600;
const BLOCKED = 1_000;
const CLASH = 5_000;
/** Landing on a name that can still move. */
const PUSH = 25;
/** Beside or above its town, or cut. */
const POOR = 10;

/**
 * One option for each name, so that none overlap and the total cost is low.
 * Each name in turn tries its options; the names it lands on move out of the
 * way, and so do the ones those land on, if that is better for all together.
 */
function settle(all: readonly (readonly Option<unknown>[])[], poor: number): { at: number[]; price: number } {
  const n = all.length;
  const at = all.map(() => 0);
  // Only names whose options reach the same part of the map can ever meet.
  const reach = all.map((options) => {
    const x = Math.min(...options.map((o) => o.rect.x));
    const y = Math.min(...options.map((o) => o.rect.y));
    return {
      x, y,
      w: Math.max(...options.map((o) => o.rect.x + o.rect.w)) - x,
      h: Math.max(...options.map((o) => o.rect.y + o.rect.h)) - y,
    };
  });
  const near = reach.map((a, i) => reach.flatMap((b, j) => (j !== i && overlaps(a, b, GAP) ? [j] : [])));
  const hits = (i: number, k: number, now: readonly number[]) =>
    near[i].filter((j) => overlaps(all[i][k].rect, all[j][now[j]].rect, GAP));
  const total = (now: readonly number[]) =>
    now.reduce((sum, k, i) => sum + all[i][k].cost + (CLASH / 2) * hits(i, k, now).length, 0);
  /** The cheapest place for `i`, keeping clear of `fixed` above all. */
  const best = (i: number, now: readonly number[], fixed: ReadonlySet<number>) => {
    let choice = 0;
    let price = Infinity;
    for (let k = 0; k < all[i].length && all[i][k].cost < price; k += 1) {
      let p = all[i][k].cost;
      for (const j of hits(i, k, now)) p += fixed.has(j) ? CLASH : PUSH;
      if (p < price) [choice, price] = [k, p];
    }
    return choice;
  };
  /** Puts option `k` first and lets the others make room. */
  const push = (i: number, k: number) => {
    const next = [...at];
    next[i] = k;
    const fixed = new Set([i]);
    const queue = hits(i, k, next);
    while (queue.length) {
      const j = queue.shift() as number;
      if (fixed.has(j) || hits(j, next[j], next).length === 0) continue;
      next[j] = best(j, next, fixed);
      fixed.add(j);
      queue.push(...hits(j, next[j], next));
    }
    return next;
  };

  let price = total(at);
  for (let pass = 0; pass < 3; pass += 1) {
    const before = price;
    for (let i = 0; i < n; i += 1) {
      const clashes = hits(i, at[i], at).length > 0;
      // A name in a good enough place stays there; one in a poor place may look for a better one.
      if (!clashes && all[i][at[i]].cost - all[i][0].cost < poor) continue;
      const limit = clashes ? Infinity : all[i][at[i]].cost - poor / 2;
      for (let k = 0; k < all[i].length && all[i][k].cost < limit; k += 1) {
        if (k === at[i]) continue;
        const next = push(i, k);
        const p = total(next);
        if (p >= price) continue;
        next.forEach((v, j) => (at[j] = v));
        price = p;
        if (hits(i, k, at).length === 0) break;
      }
    }
    if (price === before) break;
  }
  return { at, price };
}

/** Broken between words into at most `lines` lines of `width`; the last one ends in an ellipsis if it must. */
export function wrapName(name: string, lines: number, width: number, measure: (text: string) => number): string[] {
  const out: string[] = [];
  let rest = name;
  while (rest) {
    if (measure(rest) <= width) return [...out, rest];
    const words = rest.split(' ');
    let n = words.length - 1;
    while (n > 0 && measure(words.slice(0, n).join(' ')) > width) n -= 1;
    if (n === 0 || out.length === lines - 1) {
      let cut = rest;
      while (cut.length > 1 && measure(`${cut}…`) > width) cut = cut.slice(0, -1).trimEnd();
      return [...out, `${cut}…`];
    }
    out.push(words.slice(0, n).join(' '));
    rest = words.slice(n).join(' ');
  }
  return out;
}
