/**
 * How much room each town's name has, so that names never run into each other,
 * another town or a region's name.  Sizes are in label points: a name keeps its
 * size on screen while the map around it is drawn smaller on a small iPhone.
 */

import type { MapPoint } from './atlas';
import { REGION_LABELS } from './shapes';

/** A town's radius in map units. */
export const TOWN_RADIUS = 85;
export const LINE = 14;
/** Space between a town and its label, and inside the label on each side. */
export const LABEL_TOP = 4;
export const LABEL_PAD = 6;
export const labelHeight = (lines: number) => 6 + LINE * lines;

const WIDEST = 54;
const NARROWEST = 36;
const GAP = 3;
/** Half the width of a region's name, and where it starts and ends around its first baseline. */
const REGION_HALF = 36;
const REGION_TOP = -12;
const REGION_BOTTOM = 34;

export interface LabelRoom {
  lines: 1 | 2;
  /** For the words alone. */
  width: number;
}

/** `scale` is label points per map unit on the Map tab; `half` is half the screen in label points. */
export function labelRooms(towns: readonly MapPoint[], scale: number, half: number, centerX = 560): LabelRoom[] {
  const r = TOWN_RADIUS * scale;
  return towns.map((t) => {
    const room = (lines: 1 | 2) => {
      const top = t.y * scale + r + LABEL_TOP;
      const bottom = top + labelHeight(lines);
      const meets = (from: number, to: number) => from < bottom && to > top;
      let w = Math.min(WIDEST, half - 2 - Math.abs(t.x - centerX) * scale);
      for (const region of REGION_LABELS) {
        const y = region.y * scale;
        if (meets(y + REGION_TOP, y + REGION_BOTTOM)) w = Math.min(w, Math.abs(region.x - t.x) * scale - REGION_HALF - GAP);
      }
      for (const o of towns) {
        if (o === t) continue;
        const dx = Math.abs(o.x - t.x) * scale;
        const y = o.y * scale;
        if (meets(y - r * 0.9, y + r)) w = Math.min(w, dx - r * 0.8);
        if (meets(y + r + LABEL_TOP, y + r + LABEL_TOP + labelHeight(2))) w = Math.min(w, (dx - GAP) / 2);
      }
      return w;
    };
    const two = room(2);
    const lines = two >= NARROWEST ? 2 : 1;
    return { lines, width: 2 * (Math.max(NARROWEST, lines === 2 ? two : room(1)) - LABEL_PAD) };
  });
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
