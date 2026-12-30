/** The home screen mounts in every state it can be in, and its three tabs, glides and map behave.  Invented data only. */

import React from 'react';
import { Alert, StyleSheet, Text, type ViewStyle } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import PersonalHome from '../../../app/personal/index';
import { mapFault, type FakePan } from '../__fixtures__/nativeStandIns';
import { areaById, type Placed } from '../area/areas';
import { EVENTS_KEY, memoryStorage, type NoshEvent } from '../events';
import type { NamePlaces, PlacedLabel } from '../map/labels';
import { MAP_KEY, TOWNS } from '../map/mapDay';
import type { MapMotion } from '../map/MapCanvas';
import { PersonalProvider, usePersonal } from '../PersonalProvider';
import { SHOWN_KEY } from '../recent';
import { SETTINGS_KEY } from '../settings';
import type { DayKey, OpenSpan, PilotData } from '../types';

let mockParams: { reminder?: string } = {};
jest.mock('expo-router', () => {
  const { Text: Words } = jest.requireActual('react-native');
  return {
    Redirect: ({ href }: { href: string }) => <Words>{`to ${href}`}</Words>,
    router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
    useLocalSearchParams: () => mockParams,
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);

const DAYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hours = Object.fromEntries(DAYS.map((d) => [d, [[660, 900]]])) as Record<DayKey, OpenSpan[]>;
const PAINTED = 1; // a catalog ID that has a painting
const UNPAINTED = 900_001;
const LOVED = 900_020; // known from elsewhere: no restaurant here serves it
const dish = (name: string, desc: string, country = 'Vietnam') => ({ name, country, role: 'main', meal: 'either', desc, fam: 3 });
const place = (name: string, d: number) => ({
  name, address: '1 Example St', cuisine: 'x', website: 'https://example.com', hours, offers: [{ d, names: ['x'], price: '13.50' }],
});

/** The first dish leads, because the others are far less known. */
function pilot(first: number): PilotData {
  const others: [number, ReturnType<typeof dish>][] = [
    [900_010, dish('Test curry', 'Curry over rice.', 'India')],
    [900_011, dish('Test tacos', 'Tacos with salsa.', 'Mexico')],
    [900_012, dish('Test skewers', 'Grilled skewers.', 'Japan')],
    [900_013, dish('Test salad', 'Green papaya with lime.', 'Thailand')],
  ];
  const all = [[first, { ...dish('Test noodle soup', 'Clear broth and noodles.'), fam: 0 }] as const, ...others];
  return {
    area: 'Testville',
    built: '2026-01-01',
    restaurants: all.map(([id], i) => place(`Place ${i}`, id)),
    dishes: { ...Object.fromEntries(all), [LOVED]: dish('Test ramen', 'Ramen.', 'Japan') },
    nb: { [LOVED]: [[first, 0.5, 'broth, noodles']] },
  };
}

const WK = '2026-12-14#lunch';
const morning = () => new Date(2026, 11, 14, 9, 0);
const settings = (more: object = {}) => ({
  [SETTINGS_KEY]: JSON.stringify({
    onboarded: true, seeds: [], reminder: { enabled: false, hour: 11, minute: 45 }, revealPick: false, ...more,
  }),
});

type Storage = ReturnType<typeof memoryStorage>;
interface Options {
  storage?: Storage;
  data?: PilotData;
  clock?: () => Date;
}
let screens: ReactTestRenderer[] = [];

const calm = async () => {
  for (let i = 0; i < 4; i += 1) await act(async () => undefined);
};
async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await calm();
}
const tree = ({ storage = memoryStorage(settings()), data = pilot(PAINTED), clock = morning }: Options) => (
  <PersonalProvider data={{ ok: true, data }} storage={storage} clock={clock}>
    <PersonalHome />
  </PersonalProvider>
);
async function open(options: Options = {}): Promise<ReactTestRenderer> {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(tree(options));
  });
  await calm();
  await wait(100); // the map is worked out after the first frame
  screens.push(r as ReactTestRenderer);
  return r as ReactTestRenderer;
}

const all = (r: ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string');
const byId = (r: ReactTestRenderer, id: string) => all(r, id)[0] as ReactTestInstance | undefined;
const host = (r: ReactTestRenderer, id: string) => r.root.find((n) => n.props.testID === id && typeof n.type === 'string');
function plain(node: unknown): string {
  if (Array.isArray(node)) return node.map(plain).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const texts = (n: ReactTestInstance) => n.findAllByType(Text).map((t) => plain(t.props.children)).join(' | ');
const title = (r: ReactTestRenderer) => plain(byId(r, 'title')?.props.children).split('\u00a0')[0];
/** Of the layer the words of Today fade in and out with. */
const wordsOpacity = (r: ReactTestRenderer) =>
  (StyleSheet.flatten(host(r, 'today-words').props.style as ViewStyle) as ViewStyle).opacity;
const saved = (s: Storage): NoshEvent[] => JSON.parse(s.data[EVENTS_KEY] ?? '[]');
const motion = (r: ReactTestRenderer) => byId(r, 'map-canvas')?.props.motion as MapMotion;
const activeTab = (r: ReactTestRenderer) =>
  ['map', 'today', 'you'].filter((t) => host(r, `${t}-layer`).props.accessibilityElementsHidden === false);

async function press(r: ReactTestRenderer, id: string) {
  await act(async () => {
    byId(r, id)?.props.onPress?.();
  });
  await calm();
}
async function tapTab(r: ReactTestRenderer, label: string) {
  const tab = r.root.findAll((n) => n.props.accessibilityLabel === label && n.props.onPress !== undefined)[0];
  await act(async () => tab.props.onPress?.());
  await wait(700);
}
/** The gesture that a touch on `id` reaches first: the nearest one around it. */
function gestureAt(r: ReactTestRenderer, id: string): FakePan | undefined {
  const around = r.root.findAll((n) => n.props.gesture !== undefined && n.findAll((m) => m.props.testID === id).length > 0);
  return around[around.length - 1]?.props.gesture as FakePan | undefined; // found from the outside in
}
/** A drag, in steps, the way a finger sends it: on the picture, or on `id`. */
async function drag(r: ReactTestRenderer, x: number, y: number, velocity = 0, id?: string) {
  const picture = () => r.root.findAll((n) => n.props.gesture !== undefined)[0].props.gesture as FakePan;
  const gesture = () => ((id ? gestureAt(r, id) : picture()) as FakePan).handlers;
  await act(async () => gesture().onStart?.({}));
  for (const part of [0.1, 0.4, 0.7, 1])
    await act(async () => gesture().onUpdate({ translationX: x * part, translationY: y * part }));
  await act(async () => gesture().onEnd({ velocityX: x && Math.sign(x) * velocity, velocityY: y && Math.sign(y) * velocity }, true));
}

beforeEach(() => {
  jest.useFakeTimers();
  mockParams = {};
  screens = [];
});
afterEach(async () => {
  for (const r of screens) await act(async () => r.unmount());
  jest.useRealTimers();
});

describe('every state of Today mounts', () => {
  it('before onboarding, it sends the user there', async () => {
    const r = await open({ storage: memoryStorage({}) });
    expect(texts(r.root)).toBe('to /personal/onboarding');
  });

  it('first run after onboarding: explains the dish, and has everything a pick needs', async () => {
    const storage = memoryStorage(settings({ seeds: [LOVED] }));
    const r = await open({ storage });
    expect(title(r)).toBe('Test noodle soup');
    expect(plain(byId(r, 'caption')?.props.children)).toBe('Clear broth and noodles.');
    expect(texts(r.root)).toContain('$13.50 · till 3:00');
    expect(texts(r.root)).toContain('Today, 12:15 PM');
    for (const id of ['go', 'another', 'not-today', 'lunch-time', 'pick-info', 'sticker']) expect(byId(r, id)).toBeDefined();
    expect(JSON.parse(storage.data[SHOWN_KEY])[WK]).toEqual([`${PAINTED}@Place 0`]);
  });

  it('once a lunch is logged, says which enjoyed dish the pick eats like', async () => {
    const day = '2026-12-10#lunch';
    const ate = {
      id: `${day}:confirm`, at: '2026-12-10T21:00:00.000Z', windowKey: day, type: 'confirm', outcome: 'ate_other',
      dishId: 900_013, dishName: 'Test salad', restaurant: 'Place 4', isNew: true, firstPick: false,
    };
    const r = await open({ storage: memoryStorage({ ...settings({ seeds: [LOVED] }), [EVENTS_KEY]: JSON.stringify([ate]) }) });
    expect(plain(byId(r, 'caption')?.props.children)).toBe('Eats like your test ramen: both built on broth and noodles.');
  });

  it('on a holiday, says that hours may differ', async () => {
    const holiday = await open({ clock: () => new Date(2026, 11, 24, 9) });
    expect(plain(byId(holiday, 'holiday-note')?.props.children)).toBe('Holiday hours may differ. Call first.');
    expect(byId(holiday, 'go')).toBeDefined();
    expect(byId(await open(), 'holiday-note')).toBeUndefined();
  });

  it('a lunch without an answer is offered for a week', async () => {
    const went = (windowKey: string) => ({
      id: `${windowKey}:go`, at: '', type: 'response', windowKey, action: 'go', dishId: PAINTED, restaurant: 'Place 0',
      pick: { dishId: PAINTED, dishName: 'Test noodle soup', restaurant: 'Place 0', address: 'x', website: null, price: null, why: 'x', isNew: true, minute: 735 },
    });
    const pill = async (windowKey: string) =>
      byId(await open({ storage: memoryStorage({ ...settings(), [EVENTS_KEY]: JSON.stringify([went(windowKey)]) }) }), 'pending-banner');
    expect(await pill('2026-12-07#lunch')).toBeDefined();
    expect(await pill('2026-12-06#lunch')).toBeUndefined();
  });

  it('a pick with a painting, and one without', async () => {
    const painted = await open();
    expect(all(painted, 'painting').length).toBeGreaterThan(0);
    const plainOne = await open({ data: pilot(UNPAINTED) });
    expect(title(plainOne)).toBe('Test noodle soup');
    expect(all(plainOne, 'painting')).toHaveLength(0);
    expect(all(plainOne, 'pencil-bowl').length).toBeGreaterThan(0);
  });

  it('a face-down pick names nothing, on Today or on the map', async () => {
    const r = await open({ storage: memoryStorage(settings({ revealPick: true })) });
    expect(byId(r, 'turn-over')).toBeDefined();
    expect(byId(r, 'go')).toBeUndefined();
    expect(texts(host(r, 'today-layer'))).not.toContain('Test noodle soup');
    expect(all(r, 'painting')).toHaveLength(0);
    expect(byId(r, 'map-canvas')?.props.hidePicks).toBe(true);
    await tapTab(r, 'Map');
    expect(r.root.findAll((n) => /, today’s pick$/.test(String(n.props.accessibilityLabel)))).toHaveLength(0);
    await tapTab(r, 'Today');
    await press(r, 'turn-over');
    expect(title(r)).toBe('Test noodle soup');
    expect(all(r, 'painting').length).toBeGreaterThan(0);
  });

  it('after Go: the hand-off, the pin and the after-meal check', async () => {
    const r = await open();
    await press(r, 'go');
    expect(byId(r, 'undo-go')).toBeDefined();
    await wait(5100);
    for (const id of ['dine-in', 'takeout', 'delivery', 'did-you-eat', 'pin']) expect(byId(r, id)).toBeDefined();
    for (const id of ['go', 'another', 'not-today', 'lunch-time']) expect(byId(r, id)).toBeUndefined();
    await press(r, 'did-you-eat');
    for (const id of ['question', 'ate-pick', 'ate-other', 'didnt-go']) expect(byId(r, id)).toBeDefined();
  });

  it('after the third pick: see them again or sit it out', async () => {
    const r = await open();
    for (let i = 0; i < 3; i += 1) {
      await press(r, 'another');
      await wait(700);
    }
    expect(title(r)).toBe('That’s today’s three');
    expect(byId(r, 'deck-not-today')).toBeDefined();
    await press(r, 'see-again');
    await wait(700);
    expect(title(r)).toBe('Test noodle soup');
    expect(wordsOpacity(r)).toBe(1);
  });

  it('nothing open: says so, and the lunch time can still be changed', async () => {
    const shut = pilot(PAINTED);
    shut.restaurants.forEach((x) => (x.hours = { mon: [[660, 700]] }));
    const r = await open({ data: shut });
    expect(title(r)).toBe('Nothing open');
    await press(r, 'lunch-time');
    await press(r, 'slot-660');
    await wait(700);
    expect(title(r)).toBe('Test noodle soup');
    expect(wordsOpacity(r)).toBe(1);
  });

  it('after 3 PM: tomorrow’s pick', async () => {
    const r = await open({ clock: () => new Date(2026, 11, 14, 15, 5) });
    expect(texts(r.root)).toContain('Tomorrow, 12:15 PM');
    await press(r, 'go');
    await wait(5100);
    expect(texts(r.root)).toContain('Set for tomorrow | Test noodle soup at Place 0 · 12:15 PM');
  });
});

describe('gliding to the next pick', () => {
  it('a swipe up passes on the pick and shows exactly the dish the pill promised', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    const promised = String(byId(r, 'another')?.props.accessibilityLabel).replace('Another pick: ', '');
    await drag(r, 0, -260);
    expect(saved(storage)).toHaveLength(0); // only once the glide has landed
    await wait(700);
    expect(saved(storage).map((e) => e.type === 'response' && e.action)).toEqual(['another']);
    expect(title(r)).toBe(promised);
    expect(wordsOpacity(r)).toBe(1);
  });

  it('a small nudge springs back and records nothing', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    await drag(r, 0, -30);
    await wait(700);
    expect(saved(storage)).toHaveLength(0);
    expect(title(r)).toBe('Test noodle soup');
    expect(wordsOpacity(r)).toBe(1);
  });

  it('pressing twice, or Go in the middle, does one thing only', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    await press(r, 'another');
    await press(r, 'another');
    await press(r, 'go');
    await press(r, 'not-today');
    await wait(700);
    await wait(6000);
    expect(saved(storage)).toHaveLength(1);
    expect(byId(r, 'go')).toBeDefined();
  });

  it('when the pass cannot be saved, it says so and glides back to the same pick', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const base = memoryStorage(settings());
    const storage = {
      ...base,
      setItem: async (k: string, v: string) => {
        if (k === EVENTS_KEY) throw new Error('disk full');
        await base.setItem(k, v);
      },
    };
    const r = await open({ storage });
    await press(r, 'another');
    await wait(700);
    await wait(700);
    expect(alert).toHaveBeenCalledWith('Could not save', expect.any(String));
    expect(title(r)).toBe('Test noodle soup');
    expect(motion(r).from.get()).toBe(0);
    expect(motion(r).hop.get()).toBe(0);
    alert.mockRestore();
  });
});

describe('Map, Today and You', () => {
  it('opens on Today; the tabs and sideways swipes move between all three', async () => {
    const r = await open();
    expect(activeTab(r)).toEqual(['today']);
    await tapTab(r, 'Map');
    expect(activeTab(r)).toEqual(['map']);
    await drag(r, -300, 0);
    await wait(700);
    expect(activeTab(r)).toEqual(['today']);
    await tapTab(r, 'You');
    expect(activeTab(r)).toEqual(['you']);
  });

  it('a tapped reminder brings Today back from another tab', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    await tapTab(r, 'You');
    mockParams = { reminder: 'nosh-lunch-1' };
    await act(async () => r.update(tree({ storage })));
    await wait(700);
    expect(activeTab(r)).toEqual(['today']);
  });

  it('the map counts what is yours, opens a town, and leads back to the pick', async () => {
    const r = await open({ storage: memoryStorage(settings({ seeds: [LOVED] })) });
    await tapTab(r, 'Map');
    expect(plain(byId(r, 'map-score')?.props.children)).toBe('1 of these 6 is yours');
    await press(r, 'town-900011');
    expect(texts(host(r, 'map-layer'))).toContain('Test tacos');
    await press(r, 'close-town');
    expect(byId(r, 'map-score')).toBeDefined();
    await press(r, `town-${PAINTED}`);
    await press(r, 'see-today');
    await wait(700);
    expect(activeTab(r)).toEqual(['today']);
  });

  it('a tap on a name opens its town, wherever the map put the name', async () => {
    const r = await open({ storage: memoryStorage(settings({ seeds: [LOVED] })) });
    await tapTab(r, 'Map');
    expect(byId(r, 'town-name-900011')).toBeUndefined(); // not placed yet: the bowl's target has room for it
    const above: PlacedLabel = { lines: ['Test tacos'], side: { x: 0, y: -1 }, box: { x: -40, y: -24, w: 80, h: 20 } };
    await act(async () => (byId(r, 'map-canvas')?.props.onNames as (n: NamePlaces) => void)(new Map([[900_011, above]])));
    const top = (id: string) => (StyleSheet.flatten(byId(r, id)?.props.style as ViewStyle) as { top: number }).top;
    expect(top('town-name-900011')).toBeLessThan(top('town-900011'));
    await press(r, 'town-name-900011');
    expect(texts(host(r, 'map-layer'))).toContain('Test tacos');
    await press(r, 'town-900011'); // the bowl is the same button: a second tap closes the card
    expect(byId(r, 'map-score')).toBeDefined();
  });

  it('works without the map when it cannot be drawn', async () => {
    const quiet = [jest.spyOn(console, 'error'), jest.spyOn(console, 'warn')].map((s) => s.mockImplementation(() => undefined));
    mapFault.on = true;
    const r = await open();
    mapFault.on = false;
    expect(byId(r, 'map-canvas')).toBeUndefined();
    expect(byId(r, 'go')).toBeDefined();
    await tapTab(r, 'Map');
    expect(byId(r, 'map-score')).toBeDefined();
    quiet.forEach((s) => s.mockRestore());
  });

  it('You holds the settings, the journal and Erase', async () => {
    const r = await open();
    await tapTab(r, 'You');
    for (const id of ['reminder', 'reveal-pick', 'erase']) expect(byId(r, id)).toBeDefined();
    expect(texts(host(r, 'you-layer'))).toContain('No lunches yet');
  });
});

describe('a sideways swipe on Today’s card changes tabs', () => {
  const afternoon = () => new Date(2026, 11, 14, 15, 5);
  const goNow = async (r: ReactTestRenderer) => {
    await press(r, 'go');
    await wait(5100);
  };
  const shut = () => {
    const data = pilot(PAINTED);
    data.restaurants.forEach((x) => (x.hours = { mon: [[660, 700]] }));
    return data;
  };
  const went = {
    id: `${WK}:go`, at: '2026-12-14T16:00:00.000Z', windowKey: WK, type: 'response', action: 'go', dishId: 900_010, restaurant: 'Place 1',
    pick: {
      dishId: 900_010, dishName: 'Test curry', restaurant: 'Place 1', address: '1 Example St', website: null, price: '9',
      why: 'x', isNew: true, minute: 735,
    },
  };
  const ate = {
    id: `${WK}:confirm`, at: '2026-12-14T17:00:00.000Z', windowKey: WK, type: 'confirm', outcome: 'ate_pick',
    dishId: 900_010, dishName: 'Test curry', restaurant: 'Place 1', isNew: true, firstPick: true,
  };
  const states: [string, () => Options, (r: ReactTestRenderer) => Promise<void>, string[]][] = [
    ['a pick', () => ({}), calm, ['title', 'caption', 'pick-info', 'lunch-time', 'another', 'not-today']],
    ['a pick for tomorrow', () => ({ clock: afternoon }), calm, ['title', 'lunch-time']],
    ['the seconds after Go', () => ({}), (r) => press(r, 'go'), ['title', 'undo-go']],
    ['after Go', () => ({}), goNow, ['title', 'dine-in', 'takeout', 'delivery', 'did-you-eat']],
    ['after Go for tomorrow', () => ({ clock: afternoon }), goNow, ['title', 'dine-in', 'tell-when']],
    ['face down', () => ({ storage: memoryStorage(settings({ revealPick: true })) }), calm, ['title', 'turn-over']],
    ['skipped', () => ({}), (r) => press(r, 'not-today'), ['title', 'undo-not-today']],
    ['nothing open', () => ({ data: shut() }), calm, ['title', 'lunch-time']],
    [
      'after the third pick',
      () => ({}),
      async (r) => {
        for (let i = 0; i < 3; i += 1) {
          await press(r, 'another');
          await wait(700);
        }
      },
      ['title', 'see-again', 'deck-not-today'],
    ],
    ['a logged lunch', () => ({ storage: memoryStorage({ ...settings(), [EVENTS_KEY]: JSON.stringify([went, ate]) }) }), calm, ['title', 'did-you-enjoy']],
  ];

  it.each(states)('%s', async (_name, options, reach, ids) => {
    const o = options();
    const stored = o.storage ?? memoryStorage(settings());
    const r = await open({ ...o, storage: stored });
    await reach(r);
    // `today-words` is the whole card with its margins, not only what is written on it.
    const card = gestureAt(r, 'today-words');
    expect(card).toBeDefined();
    for (const id of ids) expect([id, gestureAt(r, id) === card]).toEqual([id, true]);
    const before = saved(stored);

    await drag(r, 300, 0, 0, 'today-words');
    await wait(400);
    expect(activeTab(r)).toEqual(['map']);
    await tapTab(r, 'Today');
    await drag(r, -300, 0, 0, 'today-words');
    await wait(400);
    expect(activeTab(r)).toEqual(['you']);
    expect(saved(stored)).toEqual(before);
  });

  it('but the slide bar keeps its own drag, and the card waits for it', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    const bar = gestureAt(r, 'go') as FakePan;
    expect(bar).not.toBe(gestureAt(r, 'today-words'));
    expect(bar.blocks).toEqual([gestureAt(r, 'today-words')]);
    await drag(r, 700, 0, 0, 'go'); // the test window is 750 wide
    await wait(400);
    expect(activeTab(r)).toEqual(['today']);
    expect(byId(r, 'undo-go')).toBeDefined();
  });

  it('a swipe up on the card passes on the pick and stays on Today', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    await drag(r, 20, -260, 0, 'today-words');
    await wait(700);
    expect(saved(storage).map((e) => e.type === 'response' && e.action)).toEqual(['another']);
    expect(activeTab(r)).toEqual(['today']);
  });

  it('a swipe up on the card after Go does nothing', async () => {
    const storage = memoryStorage(settings());
    const r = await open({ storage });
    await goNow(r);
    const before = saved(storage);
    await drag(r, 20, -260, 0, 'today-words');
    await wait(700);
    expect(saved(storage)).toEqual(before);
    expect(activeTab(r)).toEqual(['today']);
  });

  it('works on You too, on its title and on its settings', async () => {
    const r = await open();
    for (const id of ['you-title', 'reminder', 'erase']) {
      await tapTab(r, 'You');
      await drag(r, 300, 0, 0, id);
      await wait(400);
      expect(activeTab(r)).toEqual(['today']);
    }
  });
});

describe('data from the app before this one', () => {
  it('opens with the old settings and history, adds only the map, and leaves the rest as it was', async () => {
    const at = '2026-12-11T20:00:00.000Z';
    const key = '2026-12-11#lunch';
    const old: NoshEvent[] = [
      {
        id: `${key}:go`, at, windowKey: key, type: 'response', action: 'go', dishId: 900_010, restaurant: 'Place 1',
        pick: {
          dishId: 900_010, dishName: 'Test curry', restaurant: 'Place 1', address: '1 Example St', website: null, price: '9',
          why: 'x', isNew: true, minute: 735,
        },
      } as NoshEvent,
    ];
    const storage = memoryStorage({ ...settings({ seeds: [900_012] }), [EVENTS_KEY]: JSON.stringify(old) });
    const before = { ...storage.data };
    const r = await open({ storage });
    expect(byId(r, 'pending-banner')).toBeDefined(); // Friday's lunch still has no answer
    expect(gestureAt(r, 'pending-banner')).toBeDefined(); // and a swipe can start on it
    expect(storage.data[EVENTS_KEY]).toBe(before[EVENTS_KEY]);
    expect(storage.data[SETTINGS_KEY]).toBe(before[SETTINGS_KEY]);
    expect(Object.keys(storage.data).sort()).toEqual([EVENTS_KEY, MAP_KEY, SETTINGS_KEY, SHOWN_KEY].sort());
    const set = JSON.parse(storage.data[MAP_KEY]);
    expect(set.dayKey).toBe(WK);
    expect(set.towns.length).toBeLessThanOrEqual(TOWNS);
  });
});

describe('the lunch area', () => {
  let place: (p: Placed) => Promise<unknown>;
  function Phone() {
    const { locateArea } = usePersonal();
    place = (p) => locateArea(async () => ({ kind: 'found', distances: null, ...p }));
    return null;
  }

  it('says where the picks come from when the phone is somewhere without dishes, and opens the choice', async () => {
    let r: ReactTestRenderer | undefined;
    await act(async () => {
      r = create(
        <PersonalProvider data={{ ok: true, data: pilot(PAINTED) }} storage={memoryStorage(settings())} clock={morning}>
          <Phone />
          <PersonalHome />
        </PersonalProvider>,
      );
    });
    await calm();
    await wait(100);
    const home = r as ReactTestRenderer;
    screens.push(home);
    expect(byId(home, 'area-pill')).toBeUndefined();
    await act(async () => {
      await place({ here: areaById('berkeley') ?? null, use: null });
    });
    await calm();
    expect(byId(home, 'area-pill')?.props.accessibilityLabel).toBe('No dishes in Berkeley yet. Picks are from Downtown San Mateo');
    expect(byId(home, 'title')).toBeDefined(); // the pick is still there
    await act(async () => byId(home, 'area-pill')?.props.onPress?.());
    await calm();
    expect(byId(home, 'area-follow')?.props.value).toBe(true);
    await act(async () => byId(home, 'area-san-mateo-downtown')?.props.onPress?.());
    await calm();
    expect(byId(home, 'area-pill')).toBeUndefined();
  });
});
