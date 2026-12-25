/** What a finger can tap on the Map tab: every bowl, and every name where the map drew it (D073). */

import { buildAtlas } from '../map/atlas';
import { mapCamera, mapToScreen, type Screen } from '../map/camera';
import { overlaps, placeLabels, TOWN_RADIUS, wordScale, type NamePlaces, type PlacedLabel, type Rect } from '../map/labels';
import { selectDayMap } from '../map/mapDay';
import { dayRoads, dayTowns, type Town } from '../map/roads';
import { REGION_LABELS } from '../map/shapes';
import { TAP, townTargets } from '../map/targets';
import { mapFixture } from '../__fixtures__/mapFixture';

const PHONES: [string, Screen][] = [
  ['iPhone 16', { w: 393, h: 852, top: 120, mapBottom: 654, youTop: 256 }],
  ['iPhone SE', { w: 375, h: 667, top: 81, mapBottom: 491, youTop: 200 }],
];
const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
/** Where the canvas draws a label: `TownLabel` scales its box by `wordScale` round a point on the town's edge. */
function drawnAt(screen: Screen, t: Town, { side, box }: PlacedLabel): Rect {
  const k = wordScale(screen);
  const p = mapToScreen(screen, mapCamera(screen), { x: t.x + side.x * TOWN_RADIUS, y: t.y + side.y * TOWN_RADIUS });
  return { x: p.x + box.x * k, y: p.y + box.y * k, w: box.w * k, h: box.h * k };
}
const label = (side: { x: number; y: number }, x: number, y: number, w = 60, h = 20): PlacedLabel => ({ lines: ['x'], side, box: { x, y, w, h } });

describe.each(PHONES)('on an %s', (_name, screen) => {
  const atlas = buildAtlas(mapFixture);
  const history = { tried: [1, 30, 55], loved: [1, 30], last: 55 };
  const days = Array.from({ length: 12 }, (_, i) => {
    const towns = dayTowns(atlas, selectDayMap(atlas, history, [2 + i], `2026-12-${10 + i}#lunch`, null).towns, history, [2 + i]);
    const words = wordScale(screen);
    const placed = placeLabels({
      towns: towns.map((t) => ({ ...t, pick: t.pick >= 0 })),
      regions: REGION_LABELS.map((l) => ({ ...l, width: 70, lines: 3 })),
      roads: dayRoads(atlas, towns).map((r) => r.path),
      scale: mapCamera(screen).s / words,
      half: { w: screen.w / 2 / words, h: (screen.mapBottom - screen.top) / 2 / words },
      measure: (t) => t.length * 6.7,
    });
    const names: NamePlaces = new Map(towns.map((t, k) => [t.dishId, placed.towns[k]]));
    return { towns, names, targets: townTargets(screen, towns, names) };
  });

  it('the middle and the corners of every drawn name reach its own town, and so does the bowl', () => {
    let moved = 0;
    for (const { towns, names, targets } of days) {
      // Names are above the bowls, and later ones above earlier ones.
      const hit = (x: number, y: number) =>
        ([...targets].reverse().find((t) => t.name && inside(t.name, x, y)) ?? [...targets].reverse().find((t) => inside(t.bowl, x, y)))?.town.dishId;
      for (const t of towns) {
        const l = names.get(t.dishId) as PlacedLabel;
        if (l.side.y !== 1) moved += 1;
        const r = drawnAt(screen, t, l);
        for (const [x, y] of [[0.5, 0.5], [0.02, 0.05], [0.98, 0.05], [0.02, 0.95], [0.98, 0.95]]) {
          expect([t.name, hit(r.x + r.w * x, r.y + r.h * y)]).toEqual([t.name, t.dishId]);
        }
        const p = mapToScreen(screen, mapCamera(screen), t);
        expect(hit(p.x, p.y)).toBe(t.dishId);
      }
    }
    expect(moved).toBeGreaterThan(0); // the case that was broken
  });

  it('bowls are at least 44 points; names are too, unless something is in the way', () => {
    for (const { targets } of days) {
      for (const { bowl, name } of targets) {
        expect(Math.min(bowl.w, bowl.h)).toBeGreaterThanOrEqual(TAP);
        const n = name as Rect;
        if (n.h < TAP) {
          const taller = { ...n, y: n.y - 1, h: n.h + 2 };
          const others = targets.filter((t) => t.name !== name);
          const s = mapCamera(screen).s * TOWN_RADIUS;
          const edges = others.flatMap((t) => {
            const p = mapToScreen(screen, mapCamera(screen), t.town);
            return [t.name as Rect, { x: p.x - s, y: p.y - s, w: 2 * s, h: 2 * s }];
          });
          expect(edges.some((o) => overlaps(taller, o))).toBe(true);
        }
      }
    }
  });

  it('a lone name beside, above or under its town gets the full 44 points', () => {
    const [town] = days[0].towns;
    for (const l of [label({ x: 1, y: 0 }, 4, -10, 30), label({ x: 0, y: -1 }, -30, -24), label({ x: 0, y: 1 }, -30, 4)]) {
      const [{ name }] = townTargets(screen, [town], new Map([[town.dishId, l]]));
      expect((name as Rect).h).toBeGreaterThanOrEqual(TAP);
      expect((name as Rect).w).toBeGreaterThanOrEqual(TAP);
    }
  });

  it('without placed names, the bowl’s target keeps room for a name under it', () => {
    const [town] = days[0].towns;
    const [{ bowl, name }] = townTargets(screen, [town], null);
    expect(name).toBeNull();
    expect(bowl.h).toBe(bowl.w + 20);
  });
});
