/** Today's pure parts: the camera, the layout, the words and the order of the picks.  Invented data only. */

import { mapFixture } from '../__fixtures__/mapFixture';
import { closesAt } from '../home/TodaySheet';
import { scoreLine } from '../home/MapSheet';
import { lunchPicks, type PicksInput } from '../lunchPicks';
import { at, SPOTS } from '../map/atlas';
import { cameraAt, mapCamera, mapToScreen, settleTab, share, tabAmount, todayCamera, type Screen } from '../map/camera';
import type { LunchWindow } from '../mealWindow';
import type { Candidate } from '../rank';
import { eatsLike, linesAt, midSentence, pickCaption, pickClue, stickerFor, titleSize } from '../taste/copy';
import { ROW, TAB_BAR, todayStage } from '../taste/layout';
import type { PilotData } from '../types';
import { CALM_KEY, REGION_FILL, REGION_KEY, SHEET } from '../taste/theme';

jest.mock('expo-router', () => ({ router: {} }));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);

/** iPhone 16 and iPhone SE. */
const PHONES: [string, Screen][] = [
  ['large', { w: 390, h: 844, top: 120, mapBottom: 646, youTop: 253 }],
  ['small', { w: 375, h: 667, top: 81, mapBottom: 491, youTop: 200 }],
];
const STAGE = { y: 330, size: 347 };

describe('camera', () => {
  it.each(PHONES)('the whole map fits between the tabs and the sheet on a %s phone', (_, screen) => {
    const camera = mapCamera(screen);
    for (const spot of SPOTS) {
      const p = mapToScreen(screen, camera, spot);
      const r = 85 * camera.s;
      expect(p.x - r).toBeGreaterThan(0);
      expect(p.x + r).toBeLessThan(screen.w);
      expect(p.y - r).toBeGreaterThan(screen.top - 4);
      expect(p.y + r).toBeLessThan(screen.mapBottom);
    }
  });

  it.each(PHONES)('puts the pick on its stage, and glides from one to the next without a jump, on a %s phone', (_, screen) => {
    const [a, b] = [at(100, 200), at(300, 500)];
    const here = cameraAt(screen, STAGE, 1, 0, a, b);
    const alone = todayCamera(screen, STAGE, a);
    expect([here.x, here.s]).toEqual([alone.x, alone.s]);
    expect(here.y).toBeCloseTo(alone.y);
    expect(mapToScreen(screen, here, a)).toEqual({ x: screen.w / 2, y: expect.closeTo(STAGE.y) });
    const there = cameraAt(screen, STAGE, 1, 1, a, b);
    expect(mapToScreen(screen, there, b).y).toBeCloseTo(STAGE.y);
    let before = here;
    for (let i = 1; i <= 100; i += 1) {
      const c = cameraAt(screen, STAGE, 1, i / 100, a, b);
      expect(c.s).toBeGreaterThan(0);
      expect(Math.abs(c.x - before.x) + Math.abs(c.y - before.y)).toBeLessThan(40);
      before = c;
    }
  });

  it('with no pick, Today is the whole map', () => {
    expect(cameraAt(PHONES[0][1], STAGE, 1, 0, null, null)).toEqual(mapCamera(PHONES[0][1]));
  });

  it('shares Today between two picks, and settles on the nearest tab', () => {
    expect([0, 1, 2].map((i) => share(i, 0, 1, 0.25))).toEqual([0.75, 0.25, 0]);
    expect(share(1, 1, 1, 0)).toBe(1);
    expect([0, 1, 2].map((i) => tabAmount(1.5, i))).toEqual([0, 0.5, 0.5]);
    expect(settleTab(0.7, 1, 0)).toBe(0);
    expect(settleTab(0.9, 1, 0)).toBe(1);
    expect(settleTab(-0.08, 0, -5)).toBe(0);
    expect(settleTab(1.05, 1, 4)).toBe(2);
  });
});

describe('layout', () => {
  it.each(PHONES)('the painting stays between the tabs and the row on a %s phone', (_, { w, h }) => {
    const top = (h > 700 ? 59 : 20) + 8 + TAB_BAR;
    for (const sheet of [240, 280, 330]) {
      const { y, size } = todayStage({ width: w, height: h, top, sheet, row: ROW });
      expect(size).toBeLessThanOrEqual(w);
      // The dish itself is about 90% of its picture.
      expect(y - size * 0.45).toBeGreaterThanOrEqual(top - 2);
      expect(y + size * 0.45).toBeLessThanOrEqual(h - sheet - ROW + 2);
    }
  });
});

describe('title size', () => {
  it('is big for short names, two lines for long ones, and never cuts a word', () => {
    expect(titleSize('Pho ga', 350)).toEqual({ size: 56, lines: 1 });
    const long = titleSize('Thai basil chicken with fried rice', 335);
    expect(long.lines).toBeGreaterThan(1);
    expect(long.size).toBeGreaterThanOrEqual(26);
    for (const name of ['Khichdi', 'Chicken katsu curry', 'Vegetarian Mediterranean combination platter']) {
      const { size, lines } = titleSize(name, 335);
      expect(linesAt(name, size, 335, size)).toBeLessThanOrEqual(lines);
      expect(lines).toBeLessThanOrEqual(3);
    }
  });
});

const data: PilotData = {
  ...mapFixture,
  dishes: { ...mapFixture.dishes, '1': { ...mapFixture.dishes['1'], name: 'Tonkotsu ramen' } },
  nb: { '1': [[2, 0.4, 'broth, noodles, egg'], [3, 0.1, 'x']] },
};
const pick = (dishId: number, isNew = true) => ({ dishId, dish: data.dishes[dishId], isNew }) as Candidate;

describe('words', () => {
  it('explain the dish until a lunch is logged, then say what it eats like', () => {
    expect(pickCaption(data, pick(2), [1], 0)).toBe('Greens with lime.');
    expect(pickCaption(data, pick(2), [1], 1)).toBe('Eats like your tonkotsu ramen: both built on broth and noodles.');
    expect(pickCaption(data, pick(3), [1], 1)).toBe('Greens with lime.'); // too weak a link
    expect(pickCaption(data, pick(1), [1], 1)).toBe('One you already enjoy.');
    expect(eatsLike(data, [], 2)).toBeNull();
  });

  it('a clue never names the dish', () => {
    for (const liked of [[], [1], [2]]) expect(pickClue(data, pick(2), liked)).not.toContain(data.dishes[2].name);
  });

  it('keep the capitals that belong to a name', () => {
    expect(['Tonkotsu ramen', 'BLT', 'Pad thai'].map(midSentence)).toEqual(['tonkotsu ramen', 'BLT', 'pad thai']);
  });

  it('the sticker is only for new dishes', () => {
    expect([stickerFor(pick(1)), stickerFor(pick(1, false))]).toEqual(['New to you', null]);
  });

  it('count the map', () => {
    expect([scoreLine(0, 13), scoreLine(1, 13), scoreLine(6, 13)]).toEqual([
      '13 dishes to discover', '1 of these 13 is yours', '6 of these 13 are yours',
    ]);
  });

  it('closing time comes from the opening the lunch falls in', () => {
    const c = { restaurant: { hours: { mon: [[660, 870], [1020, 1320]] } } } as unknown as Candidate;
    const lunch = { day: 'mon' } as LunchWindow;
    expect([closesAt(c, lunch, 735), closesAt(c, lunch, 900), closesAt(c, { day: 'tue' } as LunchWindow, 735)]).toEqual([870, null, null]);
  });
});

describe('today’s picks', () => {
  const input = (skip: string[] = [], more: Partial<PicksInput> = {}): PicksInput => ({
    data, windowKey: 'W', rank: { day: 'mon', minute: 735, liked: [1], tried: [], recent: [] }, session: { skip, penalties: {} },
    shown: {}, announced: {}, ...more,
  });
  const names = (i: PicksInput) => lunchPicks(i).open.map((c) => `${c.dishId}@${c.restaurant.name}`);

  it('passing brings exactly the dish that was next, and the three never change', () => {
    const three = names(input());
    expect(three).toHaveLength(3);
    expect(names(input([three[0]]))).toEqual(three.slice(1));
    expect(names(input(three.slice(0, 2)))).toEqual(three.slice(2));
    expect(lunchPicks(input(three))).toEqual({ passed: three.map((k) => Number(k.split('@')[0])), open: [] });
  });

  it('lead with the pick already shown, then with the one the reminder named', () => {
    expect(names(input([], { announced: { W: '50@Everything' } }))[0]).toBe('50@Everything');
    expect(names(input([], { announced: { W: '50@Everything' }, shown: { W: ['60@Everything'] } }))[0]).toBe('60@Everything');
  });
});

/** WCAG contrast of two #rrggbb colors. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('colors', () => {
  it.each([...Object.entries(REGION_KEY), ['no pick', CALM_KEY] as const])('%s: small words read at 4.5 to 1, big ones at 3 to 1', (_, k) => {
    expect(contrast(k.on, k.flood)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(k.ink, k.sheet)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(k.soft, k.sheet)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(k.onBar, k.bar)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(k.onSticker, k.sticker)).toBeGreaterThanOrEqual(3);
  });

  it.each(Object.entries(REGION_FILL))('%s: map words read on both of its colors', (_, f) => {
    expect(contrast(f.ink, f.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(f.ink, f.pale)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#6b5a4b', SHEET)).toBeGreaterThanOrEqual(4.5);
  });
});
