/** The whole app with the server source on: the sign-in, the gate, home, You, leaving, and every way it can go wrong. */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { AccessibilityInfo, Alert, Text, type AlertButton } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import AccountScreen from '../../../app/personal/account';
import HistoryScreen from '../../../app/personal/history';
import PersonalHome from '../../../app/personal/index';
import { AuthProvider } from '../../auth/AuthProvider';
import { pilotFixture } from '../../personal/__fixtures__/pilotFixture';
import { useAreaSync } from '../../personal/area/useAreaSync';
import { EVENTS_KEY, memoryStorage } from '../../personal/events';
import { currentLunchWindow } from '../../personal/mealWindow';
import { usePersonal } from '../../personal/PersonalProvider';
import { useReminders } from '../../personal/source';
import { SETTINGS_KEY } from '../../personal/settings';
import { useToday } from '../../personal/useToday';
import { FakeServer, HERE } from '../__fixtures__/fakeServer';
import { ANSWERS_KEY } from '../answers';
import { AREAS_KEY, TODAY_KEY } from '../cache';
import { MOVED_KEY } from '../moveInSteps';
import ServerRoot from '../ServerRoot';

jest.mock('../serverMode', () => ({ isServerSource: true }));
jest.mock('../../personal/useToday', () => ({ ...jest.requireActual('../../personal/useToday'), useToday: jest.fn() }));
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { Text: Words } = jest.requireActual('react-native');
  return {
    Redirect: ({ href }: { href: string }) => <Words>{`to ${href}`}</Words>,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
    useLocalSearchParams: () => mockParams,
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => jest.requireActual('../../personal/__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../../personal/__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../../personal/__fixtures__/nativeStandIns').worklets);
jest.mock('../../personal/map/loadMapCanvas', () => jest.requireActual('../../personal/__fixtures__/nativeStandIns').mapCanvas);
interface Planned {
  identifier: string;
  content: { title: string; body: string };
}
let mockPlanned: Planned[] = [];
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getAllScheduledNotificationsAsync: jest.fn(async () => mockPlanned),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
    mockPlanned = mockPlanned.filter((p) => p.identifier !== id);
  }),
  scheduleNotificationAsync: jest.fn(async (p: Planned) => {
    mockPlanned = [...mockPlanned.filter((x) => x.identifier !== p.identifier), p];
  }),
}));
let mockAccuracy = 20;
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { ...jest.requireActual('../__fixtures__/fakeServer').HERE, accuracy: mockAccuracy }, timestamp: Date.now() })),
}));
const mockKeychain = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k: string) => mockKeychain.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockKeychain.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockKeychain.delete(k)),
}));
const { router } = jest.requireMock('expo-router') as { router: Record<string, jest.Mock> };

const NOON = new Date(2026, 0, 5, 9, 30); // a Monday, before the reminder
const USER = '00000000-0000-4000-8000-00000000000a';
const OTHER = '00000000-0000-4000-8000-00000000000b';
type Storage = ReturnType<typeof memoryStorage>;
let server: FakeServer;
let storage: Storage;
let r: ReactTestRenderer | null;
let alerts: jest.SpyInstance;

const phoneSettings = (more: object = {}) =>
  JSON.stringify({
    onboarded: true, seeds: [13, 10], reminder: { enabled: true, hour: 11, minute: 45 }, revealPick: false,
    area: { id: 'san-mateo-downtown', follow: true }, ...more,
  });
const ate = {
  at: '2025-12-20T20:00:00Z', windowKey: '2025-12-20#lunch', id: 'old', type: 'confirm', outcome: 'ate_pick', dishId: 12, dishName: 'Old Bowl', restaurant: 'Old Place',
  isNew: true, firstPick: true,
};

/** What the layout runs next to the screens. */
function Reminders() {
  useReminders();
  useAreaSync();
  return null;
}
const pass = (ms = 300) => act(async () => jest.advanceTimersByTimeAsync(ms));
async function open(page: React.ReactNode = <PersonalHome />) {
  await act(async () => {
    r = create(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider supabase={null}>
          <ServerRoot data={{ ok: true, data: pilotFixture }} storage={storage}>
            <Reminders />
            {page}
          </ServerRoot>
        </AuthProvider>
      </QueryClientProvider>,
    );
  });
  await pass();
}
async function close() {
  await act(async () => r?.unmount());
  r = null;
}
const parts = (id: string) => (r as ReactTestRenderer).root.findAll((n) => n.props.testID === id && typeof n.type !== 'string');
const has = (id: string) => parts(id).length > 0;
const press = async (id: string, ms = 300) => {
  const n = parts(id).find((x) => x.props.onPress);
  if (!n) throw new Error(`No button ${id}; there is ${words()}`);
  await act(async () => void n.props.onPress?.());
  await pass(ms);
};
function plain(node: unknown): string {
  if (Array.isArray(node)) return node.map(plain).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const words = () => (r as ReactTestRenderer).root.findAllByType(Text).map((t) => plain(t.props.children)).join('|').replace(/\u00a0/g, ' ');
const signIn = async (user = USER) => {
  const n = parts('user-id').find((x) => x.props.onChangeText);
  await act(async () => (n?.props.onChangeText as (t: string) => void)(user));
  await press('dev-go');
};
/** The red button of the last question. */
const agree = async (ms = 500) => {
  const buttons = alerts.mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons[1].onPress?.();
  });
  await pass(ms);
};
const signedIn = (state: 'pending' | 'complete' = 'complete') => {
  mockKeychain.set('nosh_dev_token', USER);
  server.account(USER).onboarding.state = state;
  if (state === 'pending') server.account(USER).meals = [];
};
const movedIn = () => {
  signedIn();
  storage.data[MOVED_KEY] = JSON.stringify([USER]);
  storage.data[AREAS_KEY] = '["san-mateo-downtown"]';
  storage.data[SETTINGS_KEY] = phoneSettings();
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOON });
  jest.clearAllMocks();
  mockKeychain.clear();
  mockPlanned = [];
  mockParams = {};
  mockAccuracy = 20;
  server = new FakeServer();
  server.install();
  storage = memoryStorage();
  r = null;
  alerts = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(async () => {
  // The position stays on the phone, whatever happened.
  expect(JSON.stringify(server.calls) + JSON.stringify(storage.data)).not.toMatch(new RegExp(`${HERE.latitude}|${HERE.longitude}`));
  await close();
  await jest.advanceTimersByTimeAsync(60_000); // a request under way ends, so that the next test's answers need not wait for it
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the gate', () => {
  it('asks a phone in use to sign in, then only the two questions, and moves in', async () => {
    storage.data[SETTINGS_KEY] = phoneSettings();
    storage.data[EVENTS_KEY] = JSON.stringify([ate]);
    server.account(USER).onboarding.state = 'pending';
    server.account(USER).meals = [];
    await open();
    expect(has('dev-sign-in')).toBe(true);
    expect(server.calls).toHaveLength(0);
    await signIn();
    expect(has('onboarding')).toBe(false);
    await press('limit-pork');
    await press('limits-done');
    await press('price-3000');
    expect(server.sent('PUT', /./)).toHaveLength(0);
    expect(server.sent('POST', /./)).toHaveLength(0); // no pick is asked for before the limits are known
    await press('price-done', 1000);
    expect(server.account(USER)).toMatchObject({
      onboarding: { state: 'complete', limits: ['pork'], loved: [13, 10] }, meals: [{ local_window_start: '12:00', price_limit_cents: 3000 }],
    });
    expect(server.sent('POST', /sessions$/)[0].body).toMatchObject({ area: 'san-mateo-downtown', offering_id: 'near' });
    expect(words()).toContain('Beta Broth Noodles');
    expect(useToday).not.toHaveBeenCalled();
    // The old journal is still on the phone, and still its own.
    expect(storage.data[EVENTS_KEY]).toContain('Old Place');
    expect(JSON.stringify(server.calls)).not.toContain('Old');
    expect(words()).not.toContain('Old Bowl');
    await close();
    await open(<HistoryScreen />);
    expect(words()).toMatch(/From before your account\|.*Old Bowl/);
  });
  it('takes a new account through onboarding first', async () => {
    signedIn('pending');
    await open();
    expect(has('onboarding')).toBe(true);
    await press('welcome-start');
    await press('area-pick');
    expect(has('area-san-mateo-downtown')).toBe(true);
    expect(has('area-sausalito')).toBe(false); // not ready
    await press('area-san-mateo-downtown');
    await press('pins-skip');
    await press('nudge-no');
    expect(has('food-limits')).toBe(true);
    await press('limits-done');
    await press('price-done', 1000);
    expect(server.account(USER).onboarding.state).toBe('complete');
    expect(words()).toContain('Iota Dumplings');
    expect(has('turn-over')).toBe(false);
  });
  it('shows the server’s dishes to pin, and looks through its whole catalog', async () => {
    signedIn('pending');
    await open();
    await press('welcome-start');
    await press('area-pick');
    await press('area-san-mateo-downtown');
    await press('find-dish');
    expect(words()).toContain('Dishes many people know');
    expect(words()).toContain('Kappa Stew'); // the bundled data does not have it
    const type = async (text: string) => {
      const n = parts('search-input').find((x) => x.props.onChangeText);
      await act(async () => (n?.props.onChangeText as (t: string) => void)(text));
      await pass(400); // the pause after the last key, then the answer
      await pass(400);
    };
    const asked = () => server.sent('GET', /search/).map((c) => c.path);
    await type('k');
    expect(asked()).toEqual([]);
    await type('kap');
    expect(asked()).toEqual(['/v1/dishes/search?q=kap&limit=40']);
    expect(words()).toMatch(/1 match\|/);
    await type('nothing like it');
    expect(words()).toContain('Nosh does not know “nothing like it”');
    server.offline = true;
    await type('iota');
    await pass(3000);
    await pass();
    expect(words()).toContain('Nosh could not search');
  });
  it('asks a new phone of an account that is set up only for the area', async () => {
    signedIn();
    await open();
    expect(has('welcome-back')).toBe(true);
    await press('area-pick');
    await press('area-san-mateo-downtown', 1000);
    expect(server.sent('PUT', /./)).toHaveLength(0);
    expect(has('home')).toBe(true);
  });
  it('keeps the answers and says why when moving in fails', async () => {
    signedIn('pending');
    storage.data[SETTINGS_KEY] = phoneSettings();
    await open();
    await press('limits-done');
    server.offline = true;
    await press('price-done', 5000);
    expect(words()).toContain('Nosh can’t tell whether that was saved');
    server.offline = false;
    await press('price-done', 1000);
    expect(has('home')).toBe(true);
  });
  it('gives the second account on a phone nothing of the first', async () => {
    movedIn();
    storage.data[EVENTS_KEY] = JSON.stringify([ate]);
    mockKeychain.set('nosh_dev_token', OTHER);
    server.account(OTHER).onboarding.state = 'pending';
    server.account(OTHER).meals = [];
    await open();
    await press('welcome-start');
    await press('area-pick');
    await press('area-san-mateo-downtown');
    await press('pins-skip');
    await press('nudge-no');
    await press('limits-done');
    await press('price-done', 1000);
    expect(server.account(OTHER).onboarding).toMatchObject({ state: 'complete', loved: [] });
    await close();
    await open(<HistoryScreen />);
    expect(words()).not.toContain('Old Bowl');
  });
  it('says that the server is waking up, and that it cannot be reached', async () => {
    signedIn();
    server.delay = 6000;
    await open();
    expect(words()).toContain('One moment');
    await pass(4500);
    expect(words()).toContain('waking up');
    await close();
    server.delay = 0;
    server.offline = true;
    await open();
    await pass(5000);
    expect(words()).toContain('No connection');
    server.offline = false;
    await press('try-again', 1000);
    expect(has('welcome-back')).toBe(true);
  });
  it('can sign out when the sign-in has ended', async () => {
    signedIn();
    server.expired.add(USER);
    await open();
    expect(words()).toContain('You’re signed out');
    await press('sign-out');
    expect(has('dev-sign-in')).toBe(true);
  });
});

describe('home', () => {
  it('leaves the pick to the server when the position is too rough for a walk', async () => {
    movedIn();
    mockAccuracy = 1500;
    await open();
    await pass(3000);
    expect(words()).toContain('Iota Dumplings');
    expect(server.sent('POST', /options/)).toHaveLength(0);
  });
  it('opens without a connection with the last pick, and says so', async () => {
    movedIn();
    await open();
    await close();
    server.offline = true;
    await open();
    await pass(6000);
    expect(words()).toContain('Beta Broth Noodles');
    expect(words()).toContain('No connection. Try again');
    server.offline = false;
    await press('area-pill', 1000);
    expect(words()).not.toContain('No connection');
  });
  it('says that there is no connection when there is no pick to show either', async () => {
    movedIn();
    server.offline = true;
    await open();
    await pass(6000);
    expect(words()).toContain('Nosh could not reach its server.');
    server.offline = false;
    await press('try-again', 1000);
    expect(words()).toContain('Beta Broth Noodles');
  });
  it('asks to sign in again when the sign-in ends in the middle', async () => {
    movedIn();
    await open();
    server.expired.add(USER);
    await press('another', 1000);
    expect(alerts).toHaveBeenCalledWith('You’re signed out', expect.any(String));
    expect(words()).toContain('You’re signed out. Sign in again');
    await press('area-pill');
    expect(has('dev-sign-in')).toBe(true);
  });
  it('offers a higher price for this lunch when nothing fits', async () => {
    movedIn();
    server.offerings = server.offerings.map((o) => ({ ...o, cents: 2900 }));
    await open();
    expect(words()).toMatch(/Nothing fits.*your price limit/);
    await press('raise-price', 1000);
    expect(words()).toContain('Beta Broth Noodles');
    expect(server.account(USER).meals[0].price_limit_cents).toBe(2500);
  });
  it('does not blame the user’s limits on a holiday', async () => {
    movedIn();
    server.offerings = server.offerings.map((o) => ({ ...o, cents: null }));
    server.blocked = ['holiday'];
    await open();
    expect(words()).toContain('What got in the way: the holiday. Nosh looks again for your next lunch.');
  });
  it('shows another pick with a line when a dish is gone', async () => {
    movedIn();
    await open();
    server.withdraw('near');
    await close();
    await open();
    expect(words()).toContain('That pick is gone. Here’s another.');
    await press('area-pill');
    expect(words()).not.toContain('That pick is gone');
  });
  it('undoes Not today until it is sent, and then has no way back', async () => {
    movedIn();
    await open();
    await press('not-today');
    expect(words()).toContain('Lunch skipped');
    await press('undo-not-today');
    expect(words()).not.toContain('Lunch skipped');
    await press('not-today', 6000);
    expect(words()).toContain('Lunch skipped');
    expect(has('undo-not-today')).toBe(false);
  });
  it('ends after three without a way to see them again', async () => {
    movedIn();
    await open();
    for (let i = 0; i < 3; i += 1) await press('another', 1500);
    expect(words()).toContain('That’s today’s three');
    expect(has('see-again')).toBe(false);
  });
});

describe('reminders', () => {
  it('name the open pick, and ask the server for nothing', async () => {
    movedIn();
    await open();
    const calls = server.calls.length;
    await pass(3000);
    expect(server.calls).toHaveLength(calls);
    expect(mockPlanned.map((p) => p.content.body)[0]).toContain('Beta Broth Noodles at near House');
    expect(mockPlanned.slice(1).every((p) => !/Noodles|House/.test(p.content.title + p.content.body))).toBe(true);
    expect(mockPlanned.length).toBeGreaterThan(1);
  });
  it('are gone after signing out', async () => {
    movedIn();
    await open();
    await pass(3000);
    await press('sign-out');
    expect(mockPlanned.length).toBeGreaterThan(0);
    await agree(3000);
    expect(mockPlanned).toEqual([]);
    expect(storage.data[TODAY_KEY]).toBeUndefined();
    expect(has('dev-sign-in')).toBe(true);
  });
});

describe('You', () => {
  it('has the account’s settings, true words about data, and the map credit', async () => {
    movedIn();
    await open();
    const all = words();
    expect(all).not.toMatch(/stays on this phone|no server|Personal build|Erase Nosh data on this phone/);
    for (const part of ['12:15 PM', '$25', 'You eat everything', 'Nosh’s server', 'Open Database License', 'openstreetmap.org/copyright', 'Delete my account']) expect(all).toContain(part);
    await press('change-price');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/personal/account', params: { edit: 'price' } });
  });
  it.each([
    ['price', 'price-4000', 'price-done', () => server.account(USER).meals[0].price_limit_cents, 4000],
    ['food', 'limit-dairy', 'limits-done', () => server.account(USER).onboarding.limits, ['dairy']],
  ])('changes the %s limit', async (edit, choice, finish, saved, value) => {
    movedIn();
    mockParams = { edit };
    await open(<AccountScreen />);
    server.offline = true;
    await press(choice);
    await press(finish, 5000);
    expect(router.back).not.toHaveBeenCalled();
    expect(has('problem')).toBe(true);
    server.offline = false;
    await press(finish, 1000);
    expect(saved()).toEqual(value);
    expect(router.back).toHaveBeenCalledTimes(1);
  });
  it('says that the lunches could not be loaded, not that there are none', async () => {
    movedIn();
    server.offline = true;
    await open();
    await pass(6000);
    expect(words()).toContain('No connection to your lunches');
    expect(words()).not.toContain('No lunches yet');
  });
  it('saves loved dishes in the account and the rest on the phone', async () => {
    movedIn();
    let personal: ReturnType<typeof usePersonal> | undefined;
    const Probe = () => {
      const value = usePersonal();
      React.useEffect(() => {
        personal = value;
      });
      return null;
    };
    await open(<Probe />);
    await act(async () => void personal?.updateSettings({ seeds: [12], revealPick: true }));
    await pass(1000);
    expect(server.account(USER).onboarding.loved).toEqual([12]);
    expect(personal?.settings).toMatchObject({ seeds: [12], revealPick: true });
    expect(storage.data[SETTINGS_KEY]).toContain('[13,10]');
  });
});

describe('dishes you love', () => {
  const enjoyed = () => {
    server.past('2026-01-03#lunch', 'far', USER);
    server.account(USER).onboarding.loved = [10, 13];
  };
  it('lets a pin be removed in the account, and offers it for no dish enjoyed at lunch', async () => {
    movedIn();
    enjoyed();
    mockParams = { ask: '2026-01-03#lunch' };
    await open();
    await pass(1000);
    await press('ate-pick', 1500);
    await press('enjoy-yes', 1500);
    expect(has('loved-90')).toBe(true);
    expect(has('unlove-90')).toBe(false);
    expect(words()).toContain('Pinned dishes can be removed.');
    expect(words()).toContain('3 dishes tried');
    await press('unlove-13', 1000);
    expect(has('loved-13')).toBe(false);
    expect(server.account(USER).onboarding.loved).toEqual([10]);
    expect(words()).toContain('2 dishes tried');
    expect(JSON.stringify(server.calls) + JSON.stringify(storage.data)).not.toContain('unlove');
    expect(storage.data[EVENTS_KEY]).toBeUndefined();
  });
  it('keeps a pin, and says so, without a connection', async () => {
    movedIn();
    enjoyed();
    await open();
    server.offline = true;
    await press('unlove-13', 5000);
    expect(alerts).toHaveBeenCalledWith('No connection', expect.any(String));
    expect(has('loved-13')).toBe(true);
  });
  it('does not say that there are none, or show old ones, when they could not be loaded', async () => {
    movedIn();
    server.offline = true;
    await open();
    await pass(6000);
    expect(words()).toContain('Your dishes could not be loaded.');
    expect(words()).not.toContain('None yet');
    expect(has('loved-list')).toBe(false);
  });
  it('never shows one account the pins that another left on the phone', async () => {
    movedIn();
    storage.data[MOVED_KEY] = JSON.stringify([USER, OTHER]);
    server.offline = true;
    let seeds: number[] | undefined;
    const Probe = () => {
      const { settings } = usePersonal();
      React.useEffect(() => {
        seeds = settings.seeds;
      });
      return null;
    };
    await open(<Probe />);
    expect(seeds).toEqual([]);
  });
});

it('closes an open question when its day ends, sends nothing, and asks again from the line', async () => {
  movedIn();
  await open();
  await press('go', 7000);
  await press('did-you-eat', 1000);
  expect(has('ate-pick')).toBe(true);
  await act(async () => jest.setSystemTime(new Date(2026, 0, 5, 15, 0, 5)));
  await pass(31_000);
  expect(has('ate-pick')).toBe(false);
  expect(server.sent('POST', /meals$/)).toHaveLength(0);
  await press('pending-banner', 1000);
  await press('ate-pick', 1500);
  expect(server.account(USER).journal).toMatchObject([{ outcome: 'ate_pick', meal_window_key: '2026-01-05#lunch' }]);
});

describe('leaving for good', () => {
  it('comes back to the account when the phone cannot forget the sign-in', async () => {
    movedIn();
    await open();
    const { deleteItemAsync } = jest.requireMock('expo-secure-store') as { deleteItemAsync: jest.Mock };
    deleteItemAsync.mockRejectedValueOnce(new Error('Keychain'));
    await press('sign-out');
    await agree();
    expect(alerts).toHaveBeenLastCalledWith('Something went wrong', 'Please try again.');
    expect(has('home')).toBe(true);
  });
  it('erases the server’s data, then the phone’s, signs out, and the same account can start over', async () => {
    movedIn();
    storage.data[EVENTS_KEY] = JSON.stringify([ate]);
    await open();
    await press('erase-data');
    expect(server.sent('DELETE', /./)).toHaveLength(0);
    await agree();
    expect(server.sent('DELETE', /./).map((c) => c.path)).toEqual(['/v1/me/product-data']);
    expect([storage.data[EVENTS_KEY], storage.data[SETTINGS_KEY], storage.data[TODAY_KEY]]).toEqual([undefined, undefined, undefined]);
    expect(has('dev-sign-in')).toBe(true);
    await signIn();
    await press('welcome-start');
    await press('area-pick');
    await press('area-san-mateo-downtown');
    await press('pins-skip');
    await press('nudge-no');
    await press('limits-done');
    await press('price-done', 1000);
    expect(server.account(USER)).toMatchObject({ onboarding: { state: 'complete', loved: [] }, meals: [{ price_limit_cents: 2500 }] });
    expect(has('home')).toBe(true);
  });
  it('erases nothing on the phone when the server cannot be reached', async () => {
    movedIn();
    await open();
    server.offline = true;
    await press('erase-data');
    await agree(5000);
    expect(alerts).toHaveBeenLastCalledWith('Something went wrong', expect.stringContaining('could not confirm'));
    expect(storage.data[SETTINGS_KEY]).toBeDefined();
    expect(has('home')).toBe(true);
  });
  it('deletes the account, and forgets that it was here', async () => {
    movedIn();
    await open();
    server.faults = [{ path: /account/, method: 'DELETE', how: { status: 502, body: { code: 'identity_deletion_failed' } }, times: 3 }];
    await press('delete-account');
    await agree(5000);
    expect(alerts).toHaveBeenLastCalledWith('Something went wrong', expect.stringContaining('but your sign-in was not'));
    await press('delete-account');
    await agree();
    expect(has('dev-sign-in')).toBe(true);
    expect(storage.data[MOVED_KEY]).toBe('[]');
    expect(storage.data[SETTINGS_KEY]).toBeUndefined();
  });
});

it('asks about yesterday’s lunch and shows the answer in the journal', async () => {
  movedIn();
  server.past('2026-01-04#lunch', 'far', USER);
  mockParams = { ask: '2026-01-04#lunch' };
  await open();
  await pass(1000);
  await press('ate-pick', 1500);
  expect(server.account(USER).journal).toMatchObject([{ outcome: 'ate_pick' }]);
  expect(currentLunchWindow(new Date()).key).toBe('2026-01-05#lunch');
  await close();
  mockParams = {};
  await open(<HistoryScreen />);
  expect(words()).toContain('Iota Dumplings'); // a dish that the bundled data does not have
});

describe('an answer without a connection (D078)', () => {
  const NOTE = 'Saved on this phone until Nosh can send it.';
  /** Yesterday's lunch, asked about, with the connection gone. */
  const asked = async () => {
    movedIn();
    server.past('2026-01-04#lunch', 'far', USER);
    mockParams = { ask: '2026-01-04#lunch' };
    await open();
    await pass(1000);
    server.offline = true;
  };
  it('moves on, says where the answer is, and says so no more once it is sent', async () => {
    await asked();
    await press('ate-pick', 3000);
    expect(has('enjoy-yes')).toBe(true);
    expect(words()).toContain(NOTE);
    await press('enjoy-yes', 3000);
    expect(has('payoff')).toBe(true);
    expect(words()).toContain(NOTE);
    // Whether it was new is the server's to say.
    expect(words()).toMatch(/Good lunch\|Iota Dumplings is in your journal\./);
    expect(words()).not.toMatch(/already had|New to you!|dishes you love\|/);
    expect(words()).toContain('Not sent yet');
    expect(alerts).not.toHaveBeenCalled();
    server.offline = false;
    await pass(60_000);
    expect(server.account(USER).journal).toMatchObject([{ outcome: 'ate_pick', enjoyed: true }]);
    expect(words()).toContain('New to you!');
    expect(words()).not.toMatch(/Saved on this phone|Not sent yet/);
  });
  it('shows the note above the buttons, and reads it out once', async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const read = () => say.mock.calls.filter(([text]) => text === NOTE).length;
    await asked();
    const ids: unknown[] = ['kept-note', 'enjoy-yes', 'to-today'];
    const order = () => r?.root.findAll((n) => typeof n.type === 'string' && ids.includes(n.props.testID)).map((n) => n.props.testID);
    await press('ate-pick', 3000);
    expect(order()).toEqual(['kept-note', 'enjoy-yes']);
    expect(read()).toBe(1);
    await press('enjoy-yes', 30_000);
    expect(order()).toEqual(['kept-note', 'to-today']);
    expect(read()).toBe(1);
  });
  it('asks about today’s Go after 3 PM, also for a dish that the bundled data does not have', async () => {
    movedIn();
    server.offerings = server.offerings.filter((o) => o.dish === 90);
    await open();
    await press('go', 7000);
    await close();
    jest.setSystemTime(new Date(2026, 0, 5, 15, 5));
    server.offline = true;
    await open();
    await pass(3000);
    await press('pending-banner', 1000);
    await press('ate-pick', 3000);
    await press('enjoy-yes', 3000);
    expect(has('payoff')).toBe(true);
    expect(words()).toMatch(/Iota Dumplings is in your journal/);
  });
  it('says so for a lunch that was missed too', async () => {
    await asked();
    await press('didnt-go', 3000);
    expect(words()).toMatch(new RegExp(`Nothing counts against.*${NOTE}`));
  });
  it('after a start without a connection, lists the answer and counts nothing', async () => {
    await asked();
    await press('ate-pick', 3000);
    await close();
    mockParams = {};
    await open();
    await pass(3000);
    expect(words()).toMatch(/No connection to your lunches\|They are safe in your account/);
    expect(words()).toMatch(/Iota Dumplings\|.*Not sent yet/);
    expect(words()).not.toMatch(/lunch so far|dish tried/);
    await close();
    await open(<HistoryScreen />);
    await pass(3000);
    expect(words()).toContain('Not sent yet');
    expect(words()).not.toContain('1 dish logged');
  });
  it('tells someone who signs out, keeps the answer, and sends it after the next sign-in', async () => {
    await asked();
    await press('ate-pick', 3000);
    await press('sign-out');
    expect(alerts).toHaveBeenLastCalledWith('Sign out?', expect.stringContaining('An answer has not been sent yet. It stays on this phone'), expect.anything());
    await agree();
    expect(has('dev-sign-in')).toBe(true);
    server.offline = false;
    mockParams = {};
    await signIn(OTHER);
    await pass(60_000);
    expect(server.sent('POST', /meals$/)).toHaveLength(0);
    expect(storage.data[ANSWERS_KEY]).toContain(USER);
    await close();
    mockKeychain.set('nosh_dev_token', USER);
    await open();
    await pass(1000);
    expect(server.sent('POST', /meals$/)).toMatchObject([{ user: USER }]);
    expect(storage.data[ANSWERS_KEY]).toBeUndefined();
  });
  it.each(['erase-data', 'delete-account'])('is removed by %s, and another account’s is not', async (button) => {
    await asked();
    server.offline = false;
    server.faults = [{ path: /meals$/, method: 'POST', how: { status: 500, body: {} }, times: Infinity }];
    await press('ate-pick', 3000);
    const book = JSON.parse(storage.data[ANSWERS_KEY]) as Record<string, unknown>;
    storage.data[ANSWERS_KEY] = JSON.stringify({ ...book, [OTHER]: book[USER] });
    await press(button);
    await agree();
    expect(has('dev-sign-in')).toBe(true);
    expect(Object.keys(JSON.parse(storage.data[ANSWERS_KEY]) as object)).toEqual([OTHER]);
  });
  it('is removed also when the rest of the phone’s data cannot be', async () => {
    await asked();
    await press('ate-pick', 3000);
    const { removeItem } = storage;
    storage.removeItem = async (k) => (k === SETTINGS_KEY ? Promise.reject(new Error('Broken')) : removeItem(k));
    server.offline = false;
    await press('erase-data', 0);
    expect(storage.data[ANSWERS_KEY]).toContain('ate_pick');
    await agree();
    expect(server.sent('POST', /meals/)).toHaveLength(0); // erased, not sent
    expect(server.sent('DELETE', /product-data/)).toHaveLength(1);
    expect(alerts).toHaveBeenLastCalledWith('Something went wrong', expect.any(String));
    expect(storage.data[ANSWERS_KEY]).toBeUndefined();
  });
  it('leaves nothing behind when the erasing begins while it is being sent', async () => {
    await asked();
    server.offline = false;
    server.delay = 1000;
    await press('ate-pick', 500);
    await press('enjoy-yes', 100);
    await press('erase-data', 0);
    await agree(5000);
    expect(has('dev-sign-in')).toBe(true);
    expect(storage.data[ANSWERS_KEY]).toBeUndefined();
    expect(server.account(USER).journal).toEqual([]);
    expect(server.sent('POST', /enjoyment/)).toHaveLength(0);
    expect(alerts).not.toHaveBeenCalledWith('Your answer was not saved', expect.anything());
  });
});
