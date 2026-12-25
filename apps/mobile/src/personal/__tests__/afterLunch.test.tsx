/** After lunch: the new questions save exactly what the old screens saved, and every step can be read, tapped and swiped. */

import React from 'react';
import { StyleSheet, Text, type ViewStyle } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import PersonalHome from '../../../app/personal/index';
import { mapFault, type FakePan } from '../__fixtures__/nativeStandIns';
import OldConfirm from '../__fixtures__/oldConfirm';
import OldGoingPanel from '../__fixtures__/oldGoingPanel';
import { DOUBLE_TAP_MS } from '../home/useAfterLunch';
import { lunchDay, nextPickLine, payoff } from '../afterLunch/logic';
import {
  canAnswer, EVENTS_KEY, EventStore, LunchNotYetError, memoryStorage, pendingConfirmations, sessionFor, type NoshEvent,
} from '../events';
import { buildAtlas } from '../map/atlas';
import type { Town } from '../map/roads';
import { currentLunchWindow } from '../mealWindow';
import { PersonalProvider, usePersonal } from '../PersonalProvider';
import { SHOWN_KEY } from '../recent';
import { SETTINGS_KEY } from '../settings';
import { CALM_KEY } from '../taste/theme';
import type { DayKey, OpenSpan, PilotData } from '../types';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);

const DAYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hours = Object.fromEntries(DAYS.map((d) => [d, [[660, 900]]])) as Record<DayKey, OpenSpan[]>;
const dish = (name: string, country: string, desc: string) => ({ name, country, role: 'main', meal: 'either', desc, fam: 2 });
const SOUP = 900_001;
const CURRY = 900_002;
const RICE = 900_003;
const TACOS = 900_004;
const data: PilotData = {
  area: 'Testville',
  built: '2026-01-01',
  restaurants: [
    { name: 'Place A', address: '1 Example St', cuisine: 'x', website: 'https://a.example', hours, offers: [SOUP, CURRY, RICE].map((d) => ({ d, names: ['x'], price: '12' })) },
    { name: 'Place B', address: '2 Example St', cuisine: 'x', website: null, hours, offers: [{ d: TACOS, names: ['x'], price: '9' }] },
  ],
  dishes: {
    [SOUP]: { ...dish('Test noodle soup', 'Vietnam', 'Clear broth.'), fam: 1 },
    [CURRY]: dish('Test curry', 'India', 'Curry over rice.'),
    [RICE]: dish('Test fried rice', 'China', 'Wok rice.'),
    [TACOS]: dish('Test tacos', 'Mexico', 'Tacos with salsa.'),
  } as PilotData['dishes'],
  nb: { [SOUP]: [[TACOS, 0.4, 'x']], [CURRY]: [[RICE, 0.5, 'x']] },
};

const TODAY = '2026-12-15#lunch';
const YESTERDAY = '2026-12-14#lunch';
const clock = () => new Date(2026, 11, 15, 12, 30);
const went = (windowKey: string, dishId: number): NoshEvent => ({
  id: `${windowKey}:go`, at: `${windowKey.slice(0, 10)}T19:00:00.000Z`, windowKey, type: 'response', action: 'go', dishId, restaurant: 'Place A',
  pick: {
    dishId, dishName: data.dishes[dishId].name, restaurant: 'Place A', address: '1 Example St', website: 'https://a.example', price: '12',
    why: 'x', isNew: true, minute: 735,
  },
});
const stored = (events: NoshEvent[], more: object = {}) =>
  memoryStorage({
    [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [], reminder: { enabled: false, hour: 11, minute: 45 }, revealPick: false, ...more }),
    [EVENTS_KEY]: JSON.stringify(events),
  });
type Storage = ReturnType<typeof memoryStorage>;
const saved = (s: Storage): NoshEvent[] => JSON.parse(s.data[EVENTS_KEY]);

let screens: ReactTestRenderer[] = [];
const calm = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => undefined);
};
async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await calm();
}
const inApp = (storage: Storage, screen: React.ReactNode, time = clock) => (
  <PersonalProvider data={{ ok: true, data }} storage={storage} clock={time}>
    {screen}
  </PersonalProvider>
);
async function show(storage: Storage, screen: React.ReactNode, time = clock): Promise<ReactTestRenderer> {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(inApp(storage, screen, time));
  });
  await calm();
  await wait(100);
  screens.push(r as ReactTestRenderer);
  return r as ReactTestRenderer;
}
const byId = (r: ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0];
function plain(node: unknown): string {
  if (Array.isArray(node)) return node.map(plain).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const text = (r: ReactTestRenderer, id: string) => plain(byId(r, id)?.props.children);
const words = (r: ReactTestRenderer) => r.root.findAllByType(Text).map((t) => plain(t.props.children)).join(' | ');
async function press(r: ReactTestRenderer, id: string, times = 1) {
  await wait(DOUBLE_TAP_MS); // as a person does, who reads the question first
  await pressAtOnce(r, id, times);
}
async function pressAtOnce(r: ReactTestRenderer, id: string, times = 1) {
  const node = byId(r, id);
  if (!node) throw new Error(`no ${id}`);
  // The same button twice in one go: a double tap, before React has drawn anything.
  await act(async () => {
    for (let i = 0; i < times; i += 1) if (!node.props.disabled) node.props.onPress?.();
  });
  await calm();
}
async function pressOld(r: ReactTestRenderer, label: string, times = 1) {
  const node = r.root.findAll((n) => n.props.label === label && n.props.onPress !== undefined)[0];
  if (!node) throw new Error(`no old ${label}`);
  await act(async () => {
    for (let i = 0; i < times; i += 1) node.props.onPress?.();
  });
  await calm();
}
const write = async (r: ReactTestRenderer, value: string, id?: string) => {
  const field = r.root.findAll((n) => n.props.onChangeText !== undefined && (!id || n.props.testID === id))[0];
  await act(async () => (field.props.onChangeText as (v: string) => void)(value));
  await calm();
};

beforeEach(() => {
  jest.useFakeTimers();
  mockParams = {};
  screens = [];
});
afterEach(async () => {
  for (const r of screens) await act(async () => r.unmount());
  jest.useRealTimers();
});

describe('what is saved is what the old screens saved', () => {
  type Act = (r: ReactTestRenderer) => Promise<void>;
  const paths: [string, Act, Act, number][] = [
    ['yes, and enjoyed', async (r) => { await pressOld(r, 'Yes, I ate it'); await pressOld(r, 'Yes'); },
      async (r) => { await press(r, 'ate-pick'); await press(r, 'enjoy-yes'); }, 2],
    ['yes, not for me', async (r) => { await pressOld(r, 'Yes, I ate it'); await pressOld(r, 'No'); },
      async (r) => { await press(r, 'ate-pick'); await press(r, 'enjoy-no'); }, 2],
    ['yes, skip', async (r) => { await pressOld(r, 'Yes, I ate it'); await pressOld(r, 'Skip'); },
      async (r) => { await press(r, 'ate-pick'); await press(r, 'enjoy-skip'); }, 2],
    ['something else, from the list', async (r) => { await pressOld(r, 'I ate something else'); await pressOld(r, 'Test curry'); await pressOld(r, 'Yes'); },
      async (r) => { await press(r, 'ate-other'); await press(r, `other-${CURRY}`); await press(r, 'enjoy-yes'); }, 2],
    ['something else, typed, not known', async (r) => { await pressOld(r, 'I ate something else'); await write(r, '  Grandma’s stew '); await pressOld(r, 'Save'); await pressOld(r, 'Skip'); },
      async (r) => { await press(r, 'ate-other'); await write(r, '  Grandma’s stew ', 'other-type'); await press(r, 'other-save'); await press(r, 'enjoy-skip'); }, 2],
    ['something else, typed, a known dish', async (r) => { await pressOld(r, 'I ate something else'); await write(r, 'test  TACOS'); await pressOld(r, 'Save'); await pressOld(r, 'No'); },
      async (r) => { await press(r, 'ate-other'); await write(r, 'test  TACOS', 'other-type'); await press(r, 'other-save'); await press(r, 'enjoy-no'); }, 2],
    ['didn’t go', (r) => pressOld(r, 'I didn\'t go'), (r) => press(r, 'didnt-go'), 1],
    ['every tap twice', async (r) => { await pressOld(r, 'Yes, I ate it', 2); await pressOld(r, 'Yes', 2); },
      async (r) => { await press(r, 'ate-pick', 2); await press(r, 'enjoy-yes', 2); }, 2],
  ];

  async function both(key: string, enter: string, oldPath: Act, newPath: Act) {
    // An earlier lunch in the history, so that "new" and the first-pick flag are worked out for real.
    const before = [went(key, SOUP)];
    const a = stored(before);
    const b = stored(before);
    mockParams = { windowKey: key };
    await oldPath(await show(a, <OldConfirm />));
    mockParams = {};
    const r = await show(b, <PersonalHome />);
    await press(r, enter);
    await newPath(r);
    await wait(2000);
    return { old: saved(a), now: saved(b), r };
  }

  it.each(paths)('today: %s', async (_name, oldPath, newPath, count) => {
    const { old, now } = await both(TODAY, 'did-you-eat', oldPath, newPath);
    expect(now).toEqual(old);
    expect(now).toHaveLength(1 + count);
  });

  it.each(paths)('from the reminder pill: %s', async (_name, oldPath, newPath, count) => {
    const { old, now, r } = await both(YESTERDAY, 'pending-banner', oldPath, newPath);
    expect(now).toEqual(old);
    expect(now).toHaveLength(1 + count);
    expect(byId(r, 'pending-banner')).toBeUndefined();
  });

  it('after a pass, with a dish eaten before and one loved: same "new" and "first pick"', async () => {
    const earlier: NoshEvent[] = [
      went(YESTERDAY, CURRY),
      { id: `${YESTERDAY}:confirm`, at: '2026-12-14T21:00:00.000Z', windowKey: YESTERDAY, type: 'confirm', outcome: 'ate_pick', dishId: CURRY, dishName: 'Test curry', restaurant: 'Place A', isNew: true, firstPick: true },
      { id: `${TODAY}:another:0:${RICE}@Place A`, at: '2026-12-15T18:00:00.000Z', windowKey: TODAY, type: 'response', action: 'another', dishId: RICE, restaurant: 'Place A' },
      went(TODAY, SOUP),
    ];
    for (const [old, now, isNew] of [['Yes, I ate it', 'ate-pick', false], ['Test curry', `other-${CURRY}`, false], ['Test fried rice', `other-${RICE}`, true]] as const) {
      const a = stored(earlier, { seeds: [SOUP] });
      const b = stored(earlier, { seeds: [SOUP] });
      mockParams = { windowKey: TODAY };
      const o = await show(a, <OldConfirm />);
      if (now !== 'ate-pick') await pressOld(o, 'I ate something else');
      await pressOld(o, old);
      mockParams = {};
      const r = await show(b, <PersonalHome />);
      await press(r, 'did-you-eat');
      if (now !== 'ate-pick') await press(r, 'ate-other');
      await press(r, now);
      expect(saved(b)).toEqual(saved(a));
      expect(saved(b)).toHaveLength(5);
      expect(saved(b)[4]).toMatchObject({ isNew, firstPick: false });
    }
  });

  it('the ways to get the dish: same events and links', async () => {
    const { openURL } = jest.requireMock('expo-linking') as { openURL: jest.Mock };
    function OldPanel() {
      const { events } = usePersonal();
      const session = sessionFor(events, TODAY);
      return session.go ? (
        <OldGoingPanel data={data} go={session.go} session={session} isToday look={CALM_KEY} width={350} busy={false}
          run={async (fn) => { await fn(); return true; }} />
      ) : null;
    }
    const results = [];
    for (const screen of [<OldPanel key="a" />, <PersonalHome key="b" />]) {
      openURL.mockClear();
      const storage = stored([went(TODAY, SOUP)]);
      const r = await show(storage, screen);
      for (const id of ['dine-in', 'takeout', 'delivery', 'delivery-doordash', 'dine-in']) await press(r, id);
      results.push({ events: saved(storage), links: openURL.mock.calls.map((c) => c[0]) });
    }
    expect(results[1]).toEqual(results[0]);
    expect(results[1].events).toHaveLength(4); // Go, then each way once
  });

  it('undo within five seconds saves nothing, and nothing else can be tapped meanwhile', async () => {
    const storage = stored([]);
    const r = await show(storage, <PersonalHome />);
    await press(r, 'go');
    for (const id of ['dine-in', 'takeout', 'delivery', 'did-you-eat']) expect(byId(r, id).props.disabled).toBe(true);
    await wait(4000);
    await press(r, 'undo-go');
    await wait(10_000);
    expect(saved(storage)).toEqual([]);
    expect(byId(r, 'go')).toBeDefined();
  });
});

describe('a double tap whose second half lands on the next question', () => {
  it.each([
    ['I’m back, then I didn’t go', ['did-you-eat'], 'didnt-go', 1],
    ['Yes, then Not for me', ['did-you-eat', 'ate-pick'], 'enjoy-no', 2],
    ['something else, then a dish in the list', ['did-you-eat', 'ate-other'], `other-${RICE}`, 1],
    ['a dish in the list, then Yes!', ['did-you-eat', 'ate-other', `other-${RICE}`], 'enjoy-yes', 2],
  ])('%s: no answer the user did not give', async (_name, path, second, events) => {
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />);
    for (const id of path) await press(r, id);
    await wait(150);
    await pressAtOnce(r, second);
    expect(saved(storage)).toHaveLength(events);
    await press(r, second); // and a moment later it works
    expect(saved(storage)).toHaveLength(events + 1);
  });

  it('Back to Today, then the slide bar: no Go starts', async () => {
    const r = await show(stored([went(YESTERDAY, SOUP)]), <PersonalHome />);
    await press(r, 'pending-banner');
    await press(r, 'didnt-go');
    await press(r, 'to-today');
    await pressAtOnce(r, 'go');
    expect(byId(r, 'undo-go')).toBeUndefined();
    await press(r, 'go');
    expect(byId(r, 'undo-go')).toBeDefined();
  });
});

describe('the questions on the home screen', () => {
  it('a question still open at 3 PM makes way for the next pick, which only then counts as shown', async () => {
    let at = new Date(2026, 11, 15, 14, 50);
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />, () => at);
    await press(r, 'did-you-eat');
    expect(storage.data[SHOWN_KEY] ?? '').not.toContain('2026-12-16#lunch');
    at = new Date(2026, 11, 15, 15, 1);
    await wait(30_000);
    expect(byId(r, 'question')).toBeUndefined();
    expect(saved(storage)).toHaveLength(1);
    expect(storage.data[SHOWN_KEY]).toContain('2026-12-16#lunch');
  });


  const layer = (r: ReactTestRenderer, id: string) => r.root.find((n) => n.props.testID === id && typeof n.type === 'string');
  const activeTab = (r: ReactTestRenderer) => ['map', 'today', 'you'].filter((t) => layer(r, `${t}-layer`).props.accessibilityElementsHidden === false);
  const gestureAt = (r: ReactTestRenderer, id: string) => {
    const around = r.root.findAll((n) => n.props.gesture !== undefined && n.findAll((m) => m.props.testID === id).length > 0);
    return around[around.length - 1]?.props.gesture as FakePan | undefined;
  };
  async function swipe(r: ReactTestRenderer, id: string, x: number) {
    const g = () => gestureAt(r, id) as FakePan;
    await act(async () => g().handlers.onStart({}));
    for (const part of [0.1, 0.5, 1]) await act(async () => g().handlers.onUpdate({ translationX: x * part, translationY: 0 }));
    await act(async () => g().handlers.onEnd({ velocityX: 0, velocityY: 0 }, true));
    await wait(900);
  }
  const townOf = (r: ReactTestRenderer, id: number) =>
    (byId(r, 'map-canvas').props.towns as Town[]).find((t) => t.dishId === id);

  it('each step says what the design says', async () => {
    const r = await show(stored([went(TODAY, SOUP)]), <PersonalHome />);
    expect(text(r, 'title')).toContain('On your way');
    await press(r, 'did-you-eat');
    expect(text(r, 'question')).toBe('Did you\neat it?');
    expect(text(r, 'ask-what')).toBe('Test noodle soup, today at Place A');
    await press(r, 'ate-pick');
    expect(text(r, 'question')).toBe('Did you\nenjoy it?');
    await press(r, 'enjoy-yes');
    await wait(1200);
    expect(activeTab(r)).toEqual(['map']);
    expect(text(r, 'payoff-title')).toBe('New to you!');
    expect(text(r, 'payoff-sub')).toBe('Your first dish from Vietnam is on the map.');
    expect(byId(r, 'payoff-dishes').props.accessibilityLabel ?? layer(r, 'payoff-dishes').props.accessibilityLabel).toBe('1 dish tried');
    expect(text(r, 'payoff-road')).toBe('This opens a road to test tacos.');
    expect(text(r, 'payoff-next')).toBe('Your next pick appears after 3 PM.');
    expect(words(r)).toContain('Added to dishes you love');
  });

  it('didn’t go: no payoff, and nothing held against the dish', async () => {
    const r = await show(stored([went(TODAY, SOUP)]), <PersonalHome />);
    await press(r, 'did-you-eat');
    await press(r, 'didnt-go');
    expect(text(r, 'question')).toBe('No\nworries.');
    expect(text(r, 'title')).toBe('Nothing counts against test noodle soup.');
    await press(r, 'to-today');
    expect(text(r, 'logged')).toBe('Logged: you didn’t go this time.');
  });

  it('the town is in pencil until the payoff, then in color with its pin, without a restart', async () => {
    const r = await show(stored([went(TODAY, SOUP)]), <PersonalHome />);
    await press(r, 'did-you-eat');
    await press(r, 'ate-pick');
    expect(townOf(r, SOUP)).toMatchObject({ tried: false });
    await press(r, 'enjoy-yes');
    expect(townOf(r, SOUP)).toMatchObject({ tried: false });
    await wait(500);
    expect(townOf(r, SOUP)).toMatchObject({ tried: true, loved: true });
    await press(r, 'to-map');
    expect(text(r, 'map-score')).toContain('1 of these');
  });

  it('a dish eaten instead joins today’s map at once', async () => {
    const r = await show(stored([went(YESTERDAY, SOUP)]), <PersonalHome />);
    await press(r, 'pending-banner');
    await press(r, 'ate-other');
    await press(r, `other-${RICE}`);
    await press(r, 'enjoy-no');
    await wait(500);
    expect(townOf(r, RICE)).toMatchObject({ tried: true, loved: false });
    expect(text(r, 'payoff-title')).toBe('Now you know');
    expect(text(r, 'payoff-road')).toBe('Test noodle soup is still there to try.');
    expect(text(r, 'payoff-next')).toBe('Today’s pick is waiting.');
  });

  it('every question can be swiped away, saves nothing by that, and can be opened again', async () => {
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />);
    for (const id of ['ask-what', 'ate-pick', 'didnt-go', 'question']) {
      for (const [x, tab] of [[-300, 'you'], [300, 'map']] as const) {
        await press(r, 'did-you-eat');
        await swipe(r, id, x);
        expect([id, activeTab(r)]).toEqual([id, [tab]]);
        expect(byId(r, 'question')).toBeUndefined();
        await act(async () => r.root.findAll((n) => n.props.accessibilityLabel === 'Today' && n.props.onPress !== undefined)[0].props.onPress?.());
        await wait(800);
      }
    }
    expect(saved(storage)).toHaveLength(1);
    await press(r, 'did-you-eat');
    await swipe(r, 'ask-what', -20); // too short: it springs back
    expect(byId(r, 'question')).toBeDefined();
    await press(r, 'ate-pick');
    for (const id of ['enjoy-yes', 'enjoy-no', 'enjoy-skip']) expect(gestureAt(r, id)).toBe(gestureAt(r, 'ask-what'));
    await press(r, 'enjoy-skip');
    await wait(900);
    await swipe(r, 'payoff-title', -300);
    expect(activeTab(r)).toEqual(['today']);
    expect(byId(r, 'payoff')).toBeUndefined();
    expect(text(r, 'logged')).toContain('Test noodle soup');
  });

  it('a reminder tapped while a dish is half typed goes to Today and keeps the words', async () => {
    const storage = stored([went(YESTERDAY, SOUP)]);
    const r = await show(storage, <PersonalHome />);
    await press(r, 'pending-banner');
    await press(r, 'ate-other');
    await write(r, 'Grandma’s st', 'other-type');
    mockParams = { reminder: 'nosh-lunch-1' };
    await act(async () => r.update(inApp(storage, <PersonalHome />)));
    await wait(800);
    expect(byId(r, 'other-panel')).toBeUndefined();
    expect(byId(r, 'go')).toBeDefined();
    await press(r, 'pending-banner');
    expect(byId(r, 'other-type').props.value).toBe('Grandma’s st');
    expect(saved(storage)).toHaveLength(1);
  });

  it('works when the map cannot be drawn', async () => {
    const quiet = [jest.spyOn(console, 'error'), jest.spyOn(console, 'warn')].map((s) => s.mockImplementation(() => undefined));
    mapFault.on = true;
    const r = await show(stored([went(TODAY, SOUP)]), <PersonalHome />);
    await press(r, 'did-you-eat');
    await press(r, 'ate-pick');
    await press(r, 'enjoy-yes');
    await wait(900);
    mapFault.on = false;
    expect(text(r, 'payoff-title')).toBe('New to you!');
    await press(r, 'to-today');
    await wait(900);
    expect(byId(r, 'logged')).toBeDefined();
    quiet.forEach((s) => s.mockRestore());
  });

  it('the words of a question are on a layer that is fully visible on Today', async () => {
    const r = await show(stored([went(TODAY, SOUP)]), <PersonalHome />);
    await press(r, 'did-you-eat');
    expect((StyleSheet.flatten(layer(r, 'today-words').props.style as ViewStyle) as ViewStyle).opacity).toBe(1);
  });
});

describe('a lunch that has not come yet cannot be answered (D073)', () => {
  const TOMORROW = '2026-12-16#lunch';
  const evening = () => new Date(2026, 11, 15, 19, 0);
  const ask = async (storage: Storage, key: string, time: () => Date) => {
    mockParams = { ask: key };
    return show(storage, <PersonalHome />, time);
  };

  it('opens with its own day, by the phone’s date, and stays open on every later one', () => {
    expect(canAnswer(TOMORROW, new Date(2026, 11, 15, 23, 59, 59))).toBe(false);
    for (const later of [new Date(2026, 11, 16, 0, 0), new Date(2026, 11, 16, 11, 5), new Date(2026, 11, 17, 8, 0), new Date(2027, 0, 1, 0, 0)])
      expect(canAnswer(TOMORROW, later)).toBe(true);
    // The days the clocks change in California, and picks saved without a time.
    for (const [m, d] of [[2, 8], [10, 1]]) {
      const key = `2026-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}#lunch`;
      expect(canAnswer(key, new Date(2026, m, d - 1, 23, 59))).toBe(false);
      for (const hour of [0, 1, 2, 3, 23]) expect(canAnswer(key, new Date(2026, m, d, hour, 0))).toBe(true);
    }
  });

  it('the evening before: a line in place of the button, and a link opens Today', async () => {
    const storage = stored([went(TOMORROW, SOUP)]);
    const r = await ask(storage, TOMORROW, evening);
    expect(byId(r, 'question')).toBeUndefined();
    expect(byId(r, 'pending-banner')).toBeUndefined();
    expect(text(r, 'title')).toContain('Set for tomorrow');
    expect(byId(r, 'did-you-eat')).toBeUndefined();
    expect(text(r, 'tell-when')).toBe('Tomorrow, after lunch, tell Nosh how it went.');
    expect(saved(storage)).toHaveLength(1);
  });

  it('on the day, the button is there from midnight without a restart: an early lunch need not wait', async () => {
    let at = new Date(2026, 11, 15, 23, 59, 45);
    const storage = stored([went(TOMORROW, SOUP)]);
    const r = await ask(storage, TOMORROW, () => at);
    expect(byId(r, 'question')).toBeUndefined();
    expect(byId(r, 'did-you-eat')).toBeUndefined();
    at = new Date(2026, 11, 16, 0, 0, 15);
    await wait(30_000);
    expect(text(r, 'tell-when')).toBe('After lunch, tell Nosh how it went.');
    at = new Date(2026, 11, 16, 10, 40);
    await wait(30_000);
    await press(r, 'did-you-eat');
    await press(r, 'ate-pick');
    expect(saved(storage)).toHaveLength(2);
  });

  it('a link to a lunch whose day has come still opens its question', async () => {
    const r = await ask(stored([went(TODAY, SOUP)]), TODAY, clock);
    expect(text(r, 'question')).toBe('Did you\neat it?');
  });

  it('a lunch logged too early by an older version is not asked about further until its day', async () => {
    const early: NoshEvent = {
      id: `${TOMORROW}:confirm`, at: '2026-12-16T03:00:00.000Z', windowKey: TOMORROW, type: 'confirm', outcome: 'ate_pick',
      dishId: SOUP, dishName: 'Test noodle soup', restaurant: 'Place A', isNew: true, firstPick: true,
    };
    const r = await ask(stored([went(TOMORROW, SOUP), early]), TOMORROW, evening);
    expect(byId(r, 'question')).toBeUndefined();
    expect(byId(r, 'did-you-enjoy')).toBeUndefined();
    expect(byId(r, 'logged')).toBeDefined();
  });

  it('the pill never offers one, even after the phone’s clock went back', () => {
    const events = [went(TOMORROW, SOUP)];
    expect(pendingConfirmations(events, TODAY, evening())).toEqual([]);
    expect(pendingConfirmations(events, '2026-12-17#lunch', new Date(2026, 11, 16, 15, 0))).toHaveLength(1);
  });

  it('the event log refuses both answers, writes nothing, and takes them from the start of the day', async () => {
    let at = evening();
    const storage = memoryStorage({ [EVENTS_KEY]: JSON.stringify([went(TOMORROW, SOUP)]) });
    const before = storage.data[EVENTS_KEY];
    const store = new EventStore(storage, EVENTS_KEY, () => at);
    const answer = () =>
      store.confirmMeal({ windowKey: TOMORROW, outcome: 'ate_pick', dishId: SOUP, dishName: 'Test noodle soup', restaurant: 'Place A', pickDishId: SOUP, pickWasFirst: true }, []);
    const enjoy = () => store.append({ id: `${TOMORROW}:enjoy`, type: 'enjoy', windowKey: TOMORROW, enjoyed: true });
    for (const time of [evening(), new Date(2026, 11, 15, 23, 59, 59)]) {
      at = time;
      await expect(answer()).rejects.toThrow(LunchNotYetError);
      await expect(enjoy()).rejects.toThrow(LunchNotYetError);
      expect(storage.data[EVENTS_KEY]).toBe(before);
    }
    at = new Date(2026, 11, 16, 0, 0);
    expect((await answer()).added).toBe(true);
    expect((await enjoy()).added).toBe(true);
    expect((await answer()).added).toBe(false);
  });
});

describe('a question left open does not outlive its day (D073)', () => {
  it('over 3 PM, half typed: back to the next pick, with the pill and the words kept', async () => {
    let at = new Date(2026, 11, 15, 14, 50);
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />, () => at);
    await press(r, 'did-you-eat');
    await press(r, 'ate-other');
    await write(r, 'Grandma’s st', 'other-type');
    at = new Date(2026, 11, 15, 15, 0);
    await wait(30_000);
    expect(byId(r, 'other-panel')).toBeUndefined();
    expect(byId(r, 'question')).toBeUndefined();
    expect(byId(r, 'pending-banner').props.accessibilityLabel).toBe('Today: did you eat the test noodle soup?');
    await pressAtOnce(r, 'go'); // it came up where an answer was
    expect(byId(r, 'undo-go')).toBeUndefined();
    expect(saved(storage)).toHaveLength(1);
    await press(r, 'pending-banner');
    expect(byId(r, 'other-type').props.value).toBe('Grandma’s st');
  });

  it('overnight, when the next lunch was already the current one', async () => {
    let at = new Date(2026, 11, 15, 20, 0);
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />, () => at);
    await press(r, 'pending-banner');
    expect(byId(r, 'question')).toBeDefined();
    at = new Date(2026, 11, 16, 9, 0);
    await wait(30_000);
    expect(byId(r, 'question')).toBeUndefined();
    expect(byId(r, 'go')).toBeDefined();
    expect(byId(r, 'pending-banner').props.accessibilityLabel).toBe('Yesterday: did you eat the test noodle soup?');
    expect(saved(storage)).toHaveLength(1);
  });

  it('an “I ate it” still being saved at 3 PM is kept, and the pill asks the second question', async () => {
    let at = new Date(2026, 11, 15, 14, 50);
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />, () => at);
    await press(r, 'did-you-eat');
    const { setItem } = storage;
    let release = () => undefined as void;
    storage.setItem = (k, v) => (k === EVENTS_KEY ? new Promise<void>((done) => { release = () => { void setItem(k, v).then(done); }; }) : setItem(k, v));
    await press(r, 'ate-pick');
    at = new Date(2026, 11, 15, 15, 0);
    await wait(30_000);
    expect(byId(r, 'question')).toBeUndefined();
    storage.setItem = setItem;
    await act(async () => release());
    await wait(100);
    expect(saved(storage)).toHaveLength(2);
    expect(byId(r, 'pending-banner').props.accessibilityLabel).toBe('Today: did you enjoy the test noodle soup?');
  });

  it('“Did you enjoy it?” stays within reach on the pill, until it is answered', async () => {
    let at = new Date(2026, 11, 15, 14, 50);
    const storage = stored([went(TODAY, SOUP)]);
    const r = await show(storage, <PersonalHome />, () => at);
    await press(r, 'did-you-eat');
    await press(r, 'ate-pick');
    at = new Date(2026, 11, 15, 15, 0);
    await wait(30_000);
    expect(byId(r, 'question')).toBeUndefined();
    expect(saved(storage)).toHaveLength(2);
    expect(byId(r, 'pending-banner').props.accessibilityLabel).toBe('Today: did you enjoy the test noodle soup?');
    await press(r, 'pending-banner');
    await press(r, 'enjoy-no');
    expect(saved(storage)).toHaveLength(3);
    await press(r, 'to-today');
    await wait(900);
    expect(byId(r, 'pending-banner')).toBeUndefined();
  });

  it('a payoff left open closes too', async () => {
    let at = new Date(2026, 11, 15, 14, 50);
    const r = await show(stored([went(TODAY, SOUP)]), <PersonalHome />, () => at);
    await press(r, 'did-you-eat');
    await press(r, 'ate-pick');
    await press(r, 'enjoy-yes');
    await wait(1200);
    expect(byId(r, 'payoff')).toBeDefined();
    at = new Date(2026, 11, 15, 15, 0);
    await wait(30_000);
    expect(byId(r, 'payoff')).toBeUndefined();
    expect(byId(r, 'map-score')).toBeDefined();
  });
});

describe('what the payoff says', () => {
  const atlas = buildAtlas(data);
  const ate = (dishId: number | null, name: string, isNew: boolean, enjoyed: boolean | null, outcome: 'ate_pick' | 'ate_other' = 'ate_pick'): NoshEvent[] => [
    went(TODAY, SOUP),
    { id: `${TODAY}:confirm`, at: '2026-12-15T21:00:00.000Z', windowKey: TODAY, type: 'confirm', outcome, dishId, dishName: name, restaurant: 'Place A', isNew, firstPick: true },
    { id: `${TODAY}:enjoy`, at: '2026-12-15T21:01:00.000Z', windowKey: TODAY, type: 'enjoy', enjoyed },
  ];
  const of = (events: NoshEvent[], seeds: number[]) => payoff(data, atlas, events, seeds, sessionFor(events, TODAY));

  it('claims no road that was there before, and no first dish from a known country', () => {
    const p = of(ate(SOUP, 'Test noodle soup', true, true), [TACOS]);
    expect(p).toMatchObject({ dishes: 2, countries: 2, newCountry: 'Vietnam', town: '2nd', road: null });
    expect(of(ate(CURRY, 'Test curry', true, true), [CURRY])?.love).toBe('Already in dishes you love');
  });

  it('counts a typed dish once, without a town, a country or a claim about the map', () => {
    expect(of(ate(null, 'Grandma’s stew', true, true, 'ate_other'), [])).toMatchObject({
      sub: 'Grandma’s stew is in your journal.', dishes: 1, countries: 0, town: null, love: null, newCountry: null,
    });
  });

  it('a dish eaten before is not new', () => {
    expect(of(ate(SOUP, 'Test noodle soup', false, null), [SOUP])).toMatchObject({ title: 'Good lunch', town: null, road: null, love: null });
  });

  it('says when the next pick and nudge come, by the real schedule', () => {
    const friday = new Date(2026, 11, 18, 13, 0);
    const lunch = currentLunchWindow(friday);
    const line = (enabled: boolean) => nextPickLine({ windowKey: lunch.key, lunch, now: friday, reminder: { enabled, hour: 11, minute: 45 }, events: [] });
    expect(line(false)).toBe('Your next pick appears after 3 PM.');
    expect(line(true)).toBe('Your next pick appears after 3 PM. Your nudge comes Monday at 11:45 AM.');
  });

  it('names the day of an earlier lunch', () => {
    expect(['2026-12-15', '2026-12-14', '2026-12-11', '2026-12-01'].map((d) => lunchDay(`${d}#lunch`, '2026-12-15'))).toEqual(['Today', 'Yesterday', 'Friday', 'Dec 1']);
  });
});
