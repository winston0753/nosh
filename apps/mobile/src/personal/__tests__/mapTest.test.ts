import type { Dish } from '../types';
import { cameraAt, countryCamera, screenToMap, settleTab, todayAmount, todayCamera, youCamera } from '../mapTest/camera';
import { readMapTestFlag } from '../mapTest/enabled';
import { buildTestMap, dayAt, REGION_NAMES, SPOTS, townAt } from '../mapTest/testMap';
import { addTiming, perSecond, timingOf } from '../mapTest/timing';

/** Invented dishes, about as many as the pilot data has. */
function invented(count: number): Record<string, Dish> {
  const names = ['taco', 'soup', 'grill', 'salad', 'curry', 'rice', 'pasta'];
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      String(i + 1),
      { name: `Test ${names[i % names.length]} ${i + 1}`, country: 'Atlantis', role: 'main', meal: 'either', desc: '' },
    ]),
  );
}
const painted = (id: number) => id % 3 === 0;

describe('map test switch', () => {
  it('is on only when EXPO_PUBLIC_NOSH_MAP_TEST is exactly 1', () => {
    expect(readMapTestFlag('1')).toBe(true);
    for (const off of [undefined, '', '0', 'true']) expect(readMapTestFlag(off)).toBe(false);
  });

  it('is set by the personal EAS profile and no other', () => {
    const { build } = jest.requireActual<{ build: Record<string, { env?: Record<string, string> }> }>('../../../eas.json');
    const on = Object.keys(build).filter((name) => readMapTestFlag(build[name].env?.EXPO_PUBLIC_NOSH_MAP_TEST));
    expect(on).toEqual(['personal']);
  });
});

describe('map test data', () => {
  const map = buildTestMap(invented(384), painted);

  it('places every dish once', () => {
    const ids = Object.values(map.bySpot).flatMap((list) => list.map((d) => d.id));
    expect(ids).toHaveLength(384);
    expect(new Set(ids).size).toBe(384);
    expect(Object.values(map.regionCounts).reduce((a, b) => a + b, 0)).toBe(384);
  });

  it.each([384, 178, 30])('shows 13 towns, 6 tried, in every region for 60 days (%i dishes)', (count) => {
    const m = buildTestMap(invented(count), painted);
    for (let n = 0; n < 60; n++) {
      const day = dayAt(m, n, painted);
      expect(new Set(day.towns.map((t) => t.dishId)).size).toBe(13);
      expect(day.towns.filter((t) => t.tried)).toHaveLength(6);
      expect(day.picks).toHaveLength(3);
      for (const r of REGION_NAMES) expect(day.towns.some((t) => t.region === r && !t.tried)).toBe(true);
    }
  });

  it('swaps exactly three towns a day', () => {
    for (let n = 1; n < 60; n++) {
      const before = new Set(dayAt(map, n - 1, painted).towns.map((t) => t.dishId));
      const arrived = dayAt(map, n, painted).towns.filter((t) => !before.has(t.dishId));
      expect(arrived).toHaveLength(3);
    }
  });

  it('finds each town at its own spot and none far away', () => {
    const { towns } = dayAt(map, 0, painted);
    for (const t of towns) expect(townAt(towns, t.x + 20, t.y - 20)?.id).toBe(t.id);
    expect(townAt(towns, -900, -900)).toBeUndefined();
  });
});

describe('map test camera', () => {
  const screen = { w: 393, h: 852 };
  const [a, b] = SPOTS;
  const near = (x: number, y: number) => expect(x).toBeCloseTo(y, 6);

  it('stops at the three views', () => {
    const views = [countryCamera(screen), todayCamera(screen, a), youCamera(screen)];
    views.forEach((view, tab) => {
      const c = cameraAt(screen, tab, 0, a, b);
      near(c.x, view.x);
      near(c.y, view.y);
      near(c.s, view.s);
    });
  });

  it('does not jump when a hop ends and the next pick becomes current', () => {
    const end = cameraAt(screen, 1, 1, a, b);
    const start = cameraAt(screen, 1, 0, b, a);
    near(end.x, start.x);
    near(end.y, start.y);
    near(end.s, start.s);
  });

  it('floods only around Today', () => {
    expect([0, 0.5, 1, 1.5, 2].map(todayAmount)).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it('settles a swipe at most one tab away', () => {
    expect(settleTab(0.1, 0, 0)).toBe(0);
    expect(settleTab(0.3, 0, 0)).toBe(1);
    expect(settleTab(0.1, 0, 3)).toBe(1);
    expect(settleTab(0.6, 0, 9)).toBe(1);
    expect(settleTab(1.4, 1, -9)).toBe(0);
    expect(settleTab(2.05, 2, 9)).toBe(2);
  });

  it('turns a tap back into a map point', () => {
    const c = countryCamera(screen);
    expect(screenToMap(screen, c, screen.w / 2, screen.h / 2)).toEqual({ x: c.x, y: c.y });
  });
});

describe('map test timing', () => {
  it('counts frames, slow frames and the longest gap', () => {
    const none = timingOf([]);
    expect(none).toEqual({ frames: 0, ms: 0, slow: 0, worst: 0 });
    const run = timingOf([16, 17, 50, 17]);
    expect(run).toEqual({ frames: 4, ms: 100, slow: 1, worst: 50 });
    expect(perSecond(run)).toBe(40);
    expect(perSecond(none)).toBe(0);
    expect(addTiming(run, run)).toEqual({ frames: 8, ms: 200, slow: 2, worst: 50 });
  });

  it('judges a slow frame by the usual gap, not by a fixed refresh rate', () => {
    expect(timingOf([8, 9, 17, 8, 8]).slow).toBe(1);
    expect(timingOf([16, 17, 17, 16, 17]).slow).toBe(0);
    expect(timingOf([16, 17, 33, 16, 17]).slow).toBe(1);
  });
});
