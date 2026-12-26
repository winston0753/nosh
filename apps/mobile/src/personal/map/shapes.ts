/** The five regions as drawn in the approved mockup, and the flood's contour lines. */

import { at, type MapPoint } from './atlas';
import type { RegionName } from './regions';

type Point = readonly [number, number];

/** A smooth line through the points (Catmull-Rom as Béziers). */
function smooth(points: readonly Point[]): string {
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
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

const LO = -2600;
const HI = 3800;
const shape = (points: readonly Point[], close: string) =>
  smooth(points.map(([x, y]) => [at(x, y).x, at(x, y).y] as const)) + close;

/** Painted back to front over the Char and grill ground; each closes far off screen. */
export const REGION_SHAPES: readonly { region: RegionName; path: string }[] = [
  {
    region: 'Curry and comfort',
    path: shape([[150, 40], [150, 330], [240, 345], [300, 344], [420, 338], [900, 338]], `H${HI}V${LO}H434Z`),
  },
  {
    region: 'Broth',
    path: shape(
      [[900, 330], [560, 330], [420, 326], [340, 334], [256, 316], [206, 318], [166, 330], [158, 385], [184, 430], [176, 500], [182, 560]],
      `H${HI}Z`,
    ),
  },
  {
    region: 'Bright and sour',
    path: shape(
      [[194, -700], [194, -40], [196, 40], [190, 200], [226, 258], [226, 306], [164, 328], [136, 384], [60, 392], [-200, 386], [-700, 386]],
      `H${LO}V${LO}Z`,
    ),
  },
  {
    region: 'Chile and salsa',
    path: shape(
      [[-700, 528], [-200, 528], [0, 534], [100, 536], [200, 528], [300, 536], [420, 520], [560, 524], [900, 524]],
      `H${HI}V4200H${LO}Z`,
    ),
  },
];

export const REGION_LABELS: readonly (MapPoint & { region: RegionName })[] = [
  { region: 'Bright and sour', ...at(146, 150) },
  { region: 'Curry and comfort', ...at(246, 231) },
  { region: 'Broth', ...at(334, 482) },
  { region: 'Char and grill', ...at(58, 500) },
  { region: 'Chile and salsa', ...at(334, 566) },
];

/** Uneven rings around 0, 0, in map units. */
export const RINGS = [150, 205, 262, 322]
  .map((r) => {
    const points = Array.from({ length: 9 }, (_, i): Point => {
      const a = (i * 2 * Math.PI) / 9;
      const wobble = r * (1 + 0.1 * Math.sin(2 * a + 1) + 0.06 * Math.sin(3 * a + 2));
      return [wobble * Math.cos(a), wobble * 0.94 * Math.sin(a)];
    });
    let d = `M${points[0][0]} ${points[0][1]}`;
    for (let i = 0; i < 9; i += 1) {
      const [a, b, c, e] = [points[(i + 8) % 9], points[i], points[(i + 1) % 9], points[(i + 2) % 9]];
      d +=
        `C${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6}` +
        ` ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6} ${c[0]} ${c[1]}`;
    }
    return d;
  })
  .join('');
