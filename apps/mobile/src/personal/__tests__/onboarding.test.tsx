/** Onboarding: pinning, the nudge, editing, and a preview that must leave the phone exactly as it was. */

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import Onboarding from '../../../app/personal/onboarding';
import { mapFault } from '../__fixtures__/nativeStandIns';
import OldOnboarding from '../__fixtures__/oldOnboarding';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { memoryStorage } from '../events';
import { buildAtlas } from '../map/atlas';
import type { Town } from '../map/roads';
import { cheer, pinTowns, stickerDishes, togglePin } from '../onboarding/logic';
import { PersonalProvider } from '../PersonalProvider';
import { SETTINGS_KEY } from '../settings';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);
// The real notification code runs; only the phone's side of it is watched.
let mockAllowed = true;
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: mockAllowed })),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  scheduleNotificationAsync: jest.fn(async () => 'x'),
  setNotificationHandler: jest.fn(),
}));
let mockAt = { latitude: 37.5655, longitude: -122.3235 }; // downtown San Mateo
let mockLocation = true;
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: mockLocation })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: mockAt })),
}));
const gps = jest.requireMock('expo-location') as Record<string, jest.Mock>;
const phone = jest.requireMock('expo-notifications') as Record<string, jest.Mock>;
const { router } = jest.requireMock('expo-router') as { router: Record<string, jest.Mock> };

/** From the welcome to pinning, with the area picked by hand. */
async function start(r: ReactTestRenderer) {
  await press(r, 'welcome-start');
  await press(r, 'area-pick');
  await press(r, 'area-san-mateo-downtown');
}

/** Storage that remembers every write. */
function watched(initial: Record<string, string> = {}) {
  const base = memoryStorage(initial);
  const writes: string[] = [];
  return {
    ...base,
    writes,
    setItem: async (k: string, v: string) => {
      writes.push(`${k}=${v}`);
      await base.setItem(k, v);
    },
    removeItem: async (k: string) => {
      writes.push(`${k} removed`);
      await base.removeItem(k);
    },
  };
}
type Storage = ReturnType<typeof watched>;
let screens: ReactTestRenderer[] = [];
const calm = async () => {
  for (let i = 0; i < 6; i += 1) await act(async () => undefined);
};
async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await calm();
}
async function open(storage: Storage, screen: React.ReactNode = <Onboarding />) {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(
      <PersonalProvider data={{ ok: true, data: pilotFixture }} storage={storage} clock={() => new Date(2026, 11, 14, 9, 0)}>
        <Ready>{screen}</Ready>
      </PersonalProvider>,
    );
  });
  await calm();
  await wait(100);
  screens.push(r as ReactTestRenderer);
  return r as ReactTestRenderer;
}
/** As the layout does: nothing shows before the settings have loaded. */
function Ready({ children }: { children: React.ReactNode }) {
  const { usePersonal } = jest.requireActual<typeof import('../PersonalProvider')>('../PersonalProvider');
  return usePersonal().ready ? children : null;
}
const byId = (r: ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0];
function plain(node: unknown): string {
  if (Array.isArray(node)) return node.map(plain).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const words = (r: ReactTestRenderer) => r.root.findAllByType(Text).map((t) => plain(t.props.children)).join(' | ');
async function press(r: ReactTestRenderer, id: string) {
  const node = byId(r, id);
  if (!node) throw new Error(`no ${id}`);
  await act(async () => {
    if (!node.props.disabled) node.props.onPress?.();
  });
  await calm();
}
const towns = (r: ReactTestRenderer) => byId(r, 'map-canvas').props.towns as Town[];

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockParams = {};
  mockAllowed = true;
  mockAt = { latitude: 37.5655, longitude: -122.3235 };
  mockLocation = true;
  screens = [];
});
afterEach(async () => {
  for (const r of screens) await act(async () => r.unmount());
  jest.useRealTimers();
});

describe('the first run', () => {
  it('welcomes, pins, unpins, and saves the same settings as the old screens', async () => {
    const storage = watched();
    const r = await open(storage);
    expect(plain(byId(r, 'welcome-title').props.children)).toBe('A map of\nwhat you\nlike to eat');
    await start(r);
    expect(byId(r, 'pins-continue').props.disabled).toBe(true);
    await press(r, 'dish-10');
    expect(towns(r).find((t) => t.dishId === 10)).toMatchObject({ tried: true, loved: true });
    expect(words(r)).toContain('Two more will make your first pick sharper');
    await press(r, 'dish-13');
    await press(r, 'dish-10');
    await press(r, 'dish-12');
    expect(words(r)).toContain('Continue with 2');
    await press(r, 'pins-continue');
    expect(words(r)).toContain('Monday to Friday');
    expect(words(r)).toContain('Your iPhone will ask you to allow it.');
    await press(r, 'nudge-no');
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/personal', params: { arrive: '1' } });
    expect(phone.requestPermissionsAsync).not.toHaveBeenCalled();

    const old = watched();
    const o = await open(old, <OldOnboarding />);
    const tap = async (label: string) => {
      const n = o.root.findAll((x) => x.props.onPress !== undefined && (x.props.label === label || x.findAllByType(Text).some((t) => plain(t.props.children) === label)));
      await act(async () => n[n.length - 1].props.onPress?.());
      await calm();
    };
    for (const label of ['Delta Taco Plate', 'Gamma Rice Bowl', 'Continue with 2', 'Not now']) await tap(label);
    expect(storage.data).toEqual(old.data);
    expect(gps.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('the map’s towns pin too', async () => {
    const r = await open(watched());
    await start(r);
    const [first] = towns(r);
    await press(r, `town-${first.dishId}`);
    expect(towns(r).find((t) => t.dishId === first.dishId)?.loved).toBe(true);
    await press(r, 'map-blank');
    expect(words(r)).toContain('Continue with 1');
  });

  it('Yes asks iOS once, with the time chosen', async () => {
    const storage = watched();
    const r = await open(storage);
    await start(r);
    await press(r, 'pins-skip');
    await press(r, 'nudge-earlier');
    await press(r, 'nudge-earlier');
    await press(r, 'nudge-later');
    await press(r, 'nudge-yes');
    expect(phone.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.data[SETTINGS_KEY])).toMatchObject({ onboarded: true, seeds: [], reminder: { enabled: true, hour: 11, minute: 30 } });
  });

  it('refused by iOS: the nudge is off, and onboarding still ends', async () => {
    const { Alert } = jest.requireActual<typeof import('react-native')>('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockAllowed = false;
    const storage = watched();
    const r = await open(storage);
    await start(r);
    await press(r, 'pins-skip');
    await press(r, 'nudge-yes');
    expect(alert).toHaveBeenCalledWith('Reminder is off', expect.any(String));
    expect(JSON.parse(storage.data[SETTINGS_KEY]).reminder.enabled).toBe(false);
    expect(router.replace).toHaveBeenCalled();
    alert.mockRestore();
  });

  it('finds another dish, and says so when there is none', async () => {
    const r = await open(watched());
    await start(r);
    await press(r, 'find-dish');
    const type = (q: string) => act(async () => (byId(r, 'search-input').props.onChangeText as (v: string) => void)(q));
    await type('zzz');
    expect(words(r)).toContain('No “zzz” around here yet');
    await type('flat');
    expect(words(r)).toContain('1 match');
    await press(r, 'hit-16');
    expect(byId(r, 'search')).toBeUndefined();
    expect(towns(r).find((t) => t.dishId === 16)?.loved).toBe(true);
  });

  it('works without the map when it cannot be drawn', async () => {
    const quiet = [jest.spyOn(console, 'error'), jest.spyOn(console, 'warn')].map((s) => s.mockImplementation(() => undefined));
    mapFault.on = true;
    const r = await open(watched());
    mapFault.on = false;
    await start(r);
    await press(r, 'dish-10');
    expect(words(r)).toContain('Continue with 1');
    quiet.forEach((s) => s.mockRestore());
  });
});

describe('where lunch is', () => {
  const area = (s: Storage) => JSON.parse(s.data[SETTINGS_KEY] ?? '{}').area;

  it('asks iOS only on the button, and saves the name and never the position', async () => {
    const storage = watched();
    const r = await open(storage);
    await press(r, 'welcome-start');
    expect(gps.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    await press(r, 'area-locate');
    expect(gps.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(area(storage)).toEqual({ id: 'san-mateo-downtown', follow: true });
    expect(storage.writes.join()).not.toMatch(/latitude|longitude|37\.5|122\.3/);
    await press(r, 'area-continue');
    expect(byId(r, 'pin-sheet')).toBeDefined();
  });

  it('says so where there are no dishes yet, and still goes on', async () => {
    mockAt = { latitude: 37.804, longitude: -122.271 };
    const storage = watched();
    const r = await open(storage);
    await press(r, 'welcome-start');
    await press(r, 'area-locate');
    expect(words(r)).toContain('Nosh has no dishes in Downtown Oakland. For now, picks come from Downtown San Mateo.');
    expect(area(storage)).toEqual({ id: 'san-mateo-downtown', follow: true });
    await press(r, 'area-continue');
    expect(byId(r, 'pin-sheet')).toBeDefined();
  });

  it('an answer that comes after leaving the step changes nothing', async () => {
    let answer: (v: object) => void = () => undefined;
    gps.getCurrentPositionAsync.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    const storage = watched();
    const r = await open(storage);
    await press(r, 'welcome-start');
    await press(r, 'area-locate');
    await press(r, 'onboarding-back');
    await act(async () => answer({ coords: mockAt }));
    await calm();
    expect(storage.writes).toEqual([]);
  });

  it('refused: nothing is saved, and an area can be picked instead', async () => {
    const { Alert } = jest.requireActual<typeof import('react-native')>('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockLocation = false;
    const storage = watched();
    const r = await open(storage);
    await press(r, 'welcome-start');
    await press(r, 'area-locate');
    expect(alert).toHaveBeenCalledWith('Location is off for Nosh', expect.any(String), expect.any(Array));
    expect(gps.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(storage.writes).toEqual([]);
    await press(r, 'area-pick');
    await press(r, 'area-san-mateo-downtown');
    expect(area(storage)).toEqual({ id: 'san-mateo-downtown', follow: false });
    expect(byId(r, 'pin-sheet')).toBeDefined();
    alert.mockRestore();
  });
});

describe('Change dishes', () => {
  const kept = { onboarded: true, seeds: [12, 10], reminder: { enabled: true, hour: 12, minute: 0 }, revealPick: false, revealedWindow: null, area: { id: 'san-mateo-downtown', follow: false } };
  it('opens on the pinned dishes, saves only them, and goes back', async () => {
    mockParams = { mode: 'edit' };
    const storage = watched({ [SETTINGS_KEY]: JSON.stringify(kept) });
    const r = await open(storage);
    expect(byId(r, 'welcome-start')).toBeUndefined();
    expect(towns(r).filter((t) => t.loved).map((t) => t.dishId).sort()).toEqual([10, 12]);
    await press(r, 'dish-12');
    await press(r, 'dish-13');
    await press(r, 'pins-done');
    expect(JSON.parse(storage.data[SETTINGS_KEY])).toEqual({ ...kept, askAfter: true, limits: { food: [], price: null }, seeds: [10, 13] });
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(phone.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it.each(['pins-done', 'onboarding-back'])('a double tap on %s goes back once', async (id) => {
    mockParams = { mode: 'edit' };
    const r = await open(watched({ [SETTINGS_KEY]: JSON.stringify(kept) }));
    await press(r, id);
    await press(r, id);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('the back arrow changes nothing', async () => {
    mockParams = { mode: 'edit' };
    const storage = watched({ [SETTINGS_KEY]: JSON.stringify(kept) });
    const r = await open(storage);
    await press(r, 'dish-12');
    await press(r, 'onboarding-back');
    expect(storage.writes).toEqual([]);
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

describe('Replay onboarding', () => {
  it('runs every step to the first pick, writes nothing, and asks and schedules nothing', async () => {
    mockParams = { mode: 'preview' };
    const mine = { [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [12], reminder: { enabled: true, hour: 12, minute: 0 }, revealPick: true }) };
    const storage = watched(mine);
    const r = await open(storage);
    await press(r, 'welcome-start');
    await press(r, 'area-locate');
    expect(plain(byId(r, 'area-title').props.children)).toBe('Downtown San Mateo');
    await press(r, 'area-continue');
    expect(towns(r).some((t) => t.loved)).toBe(false); // starts with nothing pinned
    await press(r, 'dish-10');
    await press(r, 'pins-continue');
    await press(r, 'nudge-later');
    await press(r, 'nudge-yes');
    await wait(2000);
    expect(byId(r, 'title')).toBeDefined(); // the first pick, face up on the real Today
    // VoiceOver gets past a touch shield, so it must not see the home underneath at all.
    expect(byId(r, 'preview-home').props.accessibilityElementsHidden).toBe(true);
    await wait(60_000);
    await press(r, 'preview-finish');
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/personal', params: { previewed: expect.any(String) } });
    expect(storage.writes).toEqual([]);
    expect(storage.data).toEqual(mine);
    for (const [name, call] of Object.entries(phone)) expect([name, call.mock.calls.length]).toEqual([name, 0]);
    for (const [name, call] of Object.entries(gps)) if (name !== 'Accuracy') expect([name, call.mock.calls.length]).toEqual([name, 0]);
  });

  it('also when the nudge is declined and nothing is pinned', async () => {
    mockParams = { mode: 'preview' };
    const storage = watched();
    const r = await open(storage);
    await start(r);
    await press(r, 'pins-skip');
    await press(r, 'nudge-no');
    await wait(2000);
    await press(r, 'preview-finish');
    expect(storage.writes).toEqual([]);
    for (const [name, call] of Object.entries(phone)) expect([name, call.mock.calls.length]).toEqual([name, 0]);
    for (const [name, call] of Object.entries(gps)) if (name !== 'Accuracy') expect([name, call.mock.calls.length]).toEqual([name, 0]);
  });
});

describe('the rules behind it', () => {
  it('pins in order, and never moves a sticker', () => {
    expect(togglePin([1, 2], 3)).toEqual([1, 2, 3]);
    expect(togglePin([1, 2, 3], 2)).toEqual([1, 3]);
    expect(stickerDishes(pilotFixture, [10])).toEqual(stickerDishes(pilotFixture, []));
    expect([0, 1, 2, 3, 6].map(cheer)[1]).toMatch(/^Two more/);
  });

  it('shows two pinned dishes that share a spot side by side in their region', () => {
    const atlas = buildAtlas(pilotFixture);
    const ids = [...atlas.places.keys()];
    const twins = ids.flatMap((a) => ids.filter((b) => a < b && atlas.places.get(a)?.id === atlas.places.get(b)?.id).map((b) => [a, b]));
    expect(twins.length).toBeGreaterThan(0);
    for (const pair of twins) {
      const shown = pinTowns(atlas, pilotFixture, pair).filter((t) => t.loved);
      expect(shown.map((t) => t.dishId).sort()).toEqual(pair);
      expect(new Set(shown.map((t) => `${t.x},${t.y}`)).size).toBe(2);
    }
  });

  it('puts one town on a spot, and the last pinned dish is always there', () => {
    const atlas = buildAtlas(pilotFixture);
    for (const pins of [[], [10, 11, 12, 13, 14, 15, 16, 17], [17, 16, 15, 14, 13, 12, 11, 10]]) {
      const shown = pinTowns(atlas, pilotFixture, pins);
      expect(new Set(shown.map((t) => t.id)).size).toBe(shown.length);
      if (pins.length) expect(shown.some((t) => t.dishId === pins[pins.length - 1])).toBe(true);
    }
  });
});
