/** The names on the map keep clear of each other, of the towns and of the loved pins. */

import { hash, SPOTS } from '../map/atlas';
import { mapCamera, type Screen } from '../map/camera';
import {
  labelRect, overlaps, pinRect, placeLabels, placeLabelsOnce, regionRect, TOWN_RADIUS, wrapName, type LabelMap, type LabelTown, type Rect,
} from '../map/labels';
import { route } from '../map/roads';
import { REGION_LABELS } from '../map/shapes';

/** About as wide as the map's own font at 13 points. */
const measure = (t: string) => t.length * 6.7;

const NAMES = [
  'Pho', 'Birria', 'Ramen', 'Pad thai', 'Bibimbap', 'Chef salad', 'Niku udon', 'Chana masala', 'Tempura udon', 'Hiyashi chuka',
  'Cheeseburger', 'Tonkotsu ramen', 'Mission burrito', 'Tandoori chicken', 'Fish tikka masala', 'Shrimp tikka masala',
  'Chicken tikka masala', 'Fried chicken sandwich', 'Stir-fried knife-cut noodles',
];

const PHONES: Record<string, Screen> = {
  // Below the tabs and above the Map tab's sheet, as `HomeScreen` works them out.
  'iPhone 16 (393)': { w: 393, h: 852, top: 120, mapBottom: 654, youTop: 256 },
  'iPhone SE (375)': { w: 375, h: 667, top: 81, mapBottom: 491, youTop: 200 },
};

/** One day's map on the real spots; `seed` decides the names, the loved dishes, the picks and which spot is empty. */
function day(seed: number, count: number, screen: Screen): LabelMap {
  const words = Math.min(1, 0.55 + (0.45 * (screen.mapBottom - screen.top)) / 574, screen.w / 375);
  const spots = count === SPOTS.length ? SPOTS : SPOTS.filter((_, i) => i !== seed % SPOTS.length);
  const towns: LabelTown[] = spots.map((s, i) => ({
    x: s.x,
    y: s.y,
    name: NAMES[hash(i, `name${seed}`) % NAMES.length],
    loved: hash(i, `loved${seed}`) % 4 === 0,
    pick: hash(i, `pick${seed}`) % 5 === 0,
  }));
  const roads = towns.slice(1).flatMap((t, i) =>
    hash(i, `road${seed}`) % 2 ? (route(towns[i], t, towns.filter((o) => o !== t && o !== towns[i])) ?? []) : [],
  );
  return {
    towns,
    regions: REGION_LABELS.map((l) => ({ ...l, width: l.region === 'Broth' ? 47 : 70, lines: l.region === 'Broth' ? 2 : 3 })),
    roads,
    scale: mapCamera(screen).s / words,
    half: { w: screen.w / 2 / words, h: (screen.mapBottom - screen.top) / 2 / words },
    measure,
  };
}

/** Closer than `gap` to a town. */
const onTown = (r: Rect, t: LabelTown, scale: number, gap = 0) => {
  const x = (t.x - 560) * scale;
  const y = (t.y - 800) * scale;
  const dx = x - Math.min(Math.max(x, r.x), r.x + r.w);
  const dy = y - Math.min(Math.max(y, r.y), r.y + r.h);
  return Math.hypot(dx, dy) < TOWN_RADIUS * scale + gap;
};

describe.each(Object.entries(PHONES))('names on the map of an %s', (_, screen) => {
  it.each([13, 14])('keep clear of names, pins and towns, and stay on the map, with %i towns', (count) => {
    const wrong: string[] = [];
    let cut = 0;
    for (let seed = 0; seed < 20; seed += 1) {
      const map = day(seed, count, screen);
      const out = placeLabels(map);
      const rects = [
        ...out.towns.map((l, i) => labelRect(map.towns[i], l, map.scale)),
        ...out.regions.map((l, i) => regionRect(map.regions[i], l, map.scale)),
      ];
      rects.forEach((r, i) => {
        const at = `day ${seed}, ${map.towns[i]?.name ?? map.regions[i - count].region}`;
        if (rects.some((o, j) => j < i && overlaps(r, o))) wrong.push(`${at}: on a name`);
        if (map.towns.some((t) => t.loved && overlaps(r, pinRect(t, map.scale)))) wrong.push(`${at}: on a pin`);
        if (map.towns.some((t) => onTown(r, t, map.scale))) wrong.push(`${at}: on a town`);
        if (Math.abs(r.x + r.w / 2) + r.w / 2 > map.half.w || Math.abs(r.y + r.h / 2) + r.h / 2 > map.half.h + 0.01)
          wrong.push(`${at}: off the map`);
      });
      cut += out.towns.filter((l) => l.lines.some((line) => line.endsWith('…'))).length;
    }
    expect(wrong).toEqual([]);
    // Rare, even with every spot taken, which a real day (13 towns) never does.
    expect(cut / (20 * count)).toBeLessThan(count === 13 ? 0.03 : 0.08);
  });

  it('never hang close under another town, as if they were its name', () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const map = day(seed, 13, screen);
      placeLabels(map).towns.forEach((l, i) => {
        const r = labelRect(map.towns[i], l, map.scale);
        const under = map.towns.filter((t, j) => {
          const x = (t.x - 560) * map.scale;
          return j !== i && (t.y - 800) * map.scale < r.y && r.x < x && r.x + r.w > x && onTown(r, t, map.scale, 16);
        });
        expect(under.map((t) => `${map.towns[i].name} under ${t.name}`)).toEqual([]);
      });
    }
  });

  it('are the same every time', () => {
    expect(placeLabels(day(3, 13, screen))).toEqual(placeLabels(day(3, 13, screen)));
  });
});

describe('one name', () => {
  const screen = PHONES['iPhone 16 (393)'];
  const alone = (name: string, loved = false) => {
    const map = { ...day(0, 13, screen), regions: [], roads: [] };
    return placeLabels({ ...map, towns: [{ x: 560, y: 800, name, loved, pick: false }] }).towns[0];
  };

  it('sits under the middle of its town', () => {
    const { side, box, lines } = alone('Pad thai', true);
    expect(side).toEqual({ x: 0, y: 1 });
    expect(box.x + box.w / 2).toBeCloseTo(0);
    expect(lines).toEqual(['Pad thai']);
  });

  it('is cut only when it does not fit on two lines', () => {
    expect(alone('Salted fish and chicken fried rice').lines).toEqual(['Salted fish and', 'chicken fried rice']);
    const long = alone('Grandmother’s slow-cooked Sunday lamb with rosemary potatoes').lines;
    expect(long).toHaveLength(2);
    expect(long[1].endsWith('…')).toBe(true);
  });

  it('moves away from a neighbor’s pin', () => {
    const map = { ...day(0, 13, screen), regions: [], roads: [] };
    const towns: LabelTown[] = [
      { x: 560, y: 600, name: 'Chef salad', loved: false, pick: false },
      { x: 530, y: 860, name: 'Pho', loved: true, pick: false },
    ];
    const [label] = placeLabels({ ...map, towns }).towns;
    expect(label.lines).toEqual(['Chef salad']);
    expect(label.side).toEqual({ x: 0, y: 1 });
    expect(label.box.x + label.box.w / 2).toBeLessThan(0);
    expect(overlaps(labelRect(towns[0], label, map.scale), pinRect(towns[1], map.scale))).toBe(false);
  });
});

describe('breaking a name', () => {
  const wide = (t: string) => t.length * 7;

  it('wraps between words, and cuts only when it must', () => {
    expect(wrapName('Pho bo', 2, 60, wide)).toEqual(['Pho bo']);
    expect(wrapName('Scallion oil noodles', 2, 84, wide)).toEqual(['Scallion oil', 'noodles']);
    expect(wrapName('Salted fish and chicken fried rice', 2, 84, wide)).toEqual(['Salted fish', 'and chicken…']);
    expect(wrapName('Hiyashichukasoba', 2, 56, wide)).toEqual(['Hiyashi…']);
    expect(wrapName('Beef chow fun', 1, 70, wide)).toEqual(['Beef chow…']);
  });
});

it('places the names of an equal map once, and of any other map anew', () => {
  const screen = PHONES['iPhone 16 (393)'];
  const map = day(3, 13, screen);
  const first = placeLabelsOnce(map);
  expect(first).toEqual(placeLabels(map));
  expect(placeLabelsOnce(day(3, 13, screen))).toBe(first);
  const pinned = { ...map, towns: map.towns.map((t, i) => (i === 0 ? { ...t, loved: !t.loved } : t)) };
  expect(placeLabelsOnce(pinned)).toEqual(placeLabels(pinned));
  for (let seed = 4; seed < 8; seed += 1) placeLabelsOnce(day(seed, 13, screen));
  const again = placeLabelsOnce(map); // forgotten by now
  expect(again).not.toBe(first);
  expect(again).toEqual(first);
});
