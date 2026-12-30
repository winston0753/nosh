/** What the user does not eat, and the most a dish may cost: settings that nothing overrides (D077).  Invented data only. */

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import SettingsScreen from '../../../app/personal/settings';
import TodayScreen from '../../../app/personal/index';
import { parsePilotData } from '../data';
import { memoryStorage } from '../events';
import { dollars, isLimited, knownLimits, limitWords, NO_LIMITS, parseLimits, withinLimits } from '../limits';
import { buildAtlas } from '../map/atlas';
import { PersonalProvider } from '../PersonalProvider';
import { rankLunch } from '../rank';
import { SHOWN_KEY } from '../recent';
import { planReminders } from '../reminder';
import { parseSettings, SETTINGS_KEY } from '../settings';
import type { DayKey, Offer, OpenSpan, PilotData } from '../types';

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));

const DAYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hours = Object.fromEntries(DAYS.map((d) => [d, [[660, 900]]])) as Record<DayKey, OpenSpan[]>;
const dish = (name: string, no?: string[]) => ({ name, country: 'Japan', role: 'main', meal: 'either', desc: 'Invented.', fam: 1, ...(no && { no }) });
const place = (name: string, ...offers: Offer[]) => ({ name, address: 'x', cuisine: 'x', website: null, hours, offers });
const offer = (d: number, price: string | null, no?: string[]): Offer => ({ d, names: ['x'], price, ...(no && { no }) });
const ALL = ['meat_and_fish', 'pork', 'beef', 'fish', 'shellfish', 'dairy', 'spicy'];
const data: PilotData = {
  area: 'Testville', built: '2026-01-01', limits: ALL,
  restaurants: [
    place('A', offer(1, '14.50'), offer(2, '22')),
    place('B', offer(3, null), offer(4, '18 / 27', ['shellfish'])),
    place('C', offer(4, '19')),
  ],
  dishes: { 1: dish('Pork bowl', ['meat_and_fish', 'pork']), 2: dish('Cheese plate', ['dairy']), 3: dish('Greens'), 4: dish('Rice') },
  nb: {},
};
const left = (d: PilotData) => d.restaurants.flatMap((r) => r.offers.map((o) => `${o.d}@${r.name}`));
const only = (food: string[], price: number | null = null) => left(withinLimits(data, parseLimits({ food, price } as never)));

describe('the limits', () => {
  it('are off for everyone until chosen, and then nothing changes at all', () => {
    expect(parseSettings('{"onboarded":true,"seeds":[1]}').limits).toEqual({ food: [], price: null });
    expect(withinLimits(data, NO_LIMITS)).toBe(data);
    expect(isLimited(NO_LIMITS)).toBe(false);
    expect(parseLimits({ food: ['spicy', 'nuts', 'pork'], price: 17 } as never)).toEqual({ food: ['pork', 'spicy'], price: null });
  });

  it('leave out a dish by its facts, and an offer by its menu line', () => {
    expect(only(['pork'])).toEqual(['2@A', '3@B', '4@B', '4@C']);
    expect(only(['shellfish'])).toEqual(['1@A', '2@A', '3@B', '4@C']);
    expect(only(['meat_and_fish', 'dairy'])).toEqual(['3@B', '4@B', '4@C']);
  });

  it('a price limit goes by the first price on the menu, and leaves out a dish without one', () => {
    expect(['14.50', '$ 9.95', '18 / 27', '$9.99/9pcs', 'from $12', 'MP', null].map(dollars)).toEqual([14.5, 9.95, 18, 9.99, 12, null, null]);
    expect(only([], 15)).toEqual(['1@A']);
    expect(only([], 20)).toEqual(['1@A', '4@B', '4@C']);
    expect(only([], 25)).toEqual(['1@A', '2@A', '4@B', '4@C']);
  });

  it('data without marks offers no food limits, and one already chosen leaves nothing rather than guess', () => {
    const { limits: _, ...old } = data;
    expect(knownLimits(old)).toEqual([]);
    expect(knownLimits(data)).toHaveLength(7);
    expect(left(withinLimits(old, { food: ['pork'], price: null }))).toEqual([]);
    expect(left(withinLimits(old, { food: [], price: 15 }))).toEqual(['1@A']);
    const parsed = parsePilotData(data);
    expect(parsed.ok && parsed.data.limits).toEqual(ALL);
  });

  it('say themselves in words', () => {
    expect(limitWords({ food: ['meat_and_fish'], price: null })).toBe('no meat or fish');
    expect(limitWords({ food: ['pork', 'dairy', 'spicy'], price: 15 })).toBe('no pork, dairy or spicy food, and nothing over $15');
    expect(limitWords({ food: [], price: 20 })).toBe('nothing over $20');
  });

  it('hold for the ranking, whatever is loved, for the map and for its count of dishes to try', () => {
    const mine = withinLimits(data, { food: ['pork'], price: 20 });
    const { candidates } = rankLunch(mine, { day: 'mon', minute: 735, liked: [1, 2], tried: [], skip: [], penalties: {}, turn: { date: '2026-12-14', before: [], lunches: 5 } });
    expect(new Set(candidates.map((c) => c.dishId))).toEqual(new Set([4]));
    const places = [...buildAtlas(mine).places.values()];
    expect(places.filter((p) => p.lunch).map((p) => p.dishId)).toEqual([4]);
  });
});

describe('reminders', () => {
  const input = { reminder: { enabled: true, hour: 11, minute: 45 }, now: new Date(2026, 11, 14, 9), seeds: [], events: [], count: 1 };
  it('name only what the limits leave, also when another dish was on screen before', () => {
    const mine = withinLimits(data, { food: ['pork'], price: 20 });
    expect(planReminders({ ...input, data: mine, limited: true, shown: { '2026-12-14#lunch': ['1@A'] } })[0].announced).toMatch(/^4@/);
  });
  it('are not sent when nothing is left', () => {
    const none = withinLimits(data, { food: ['pork', 'dairy'], price: 15 });
    expect(left(none)).toEqual([]);
    expect(planReminders({ ...input, data: none, limited: true })).toEqual([]);
  });
});

describe('on the phone', () => {
  let screen: ReactTestRenderer;
  const calm = async () => {
    for (let i = 0; i < 8; i += 1) await act(async () => undefined);
  };
  async function open(child: React.ReactNode, limits: object | undefined, from: PilotData = data, more: Record<string, string> = {}) {
    const storage = memoryStorage({ [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [], revealPick: false, limits }), ...more });
    await act(async () => {
      screen = create(
        <PersonalProvider data={{ ok: true, data: from }} storage={storage} clock={() => new Date(2026, 11, 14, 9)}>
          {child}
        </PersonalProvider>,
      );
    });
    await calm();
    return storage;
  }
  const byId = (id: string) => screen.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0] as ReactTestInstance | undefined;
  const words = () => {
    const plain = (n: unknown): string => (Array.isArray(n) ? n.map(plain).join('') : React.isValidElement<{ children?: unknown }>(n) ? plain(n.props.children) : typeof n === 'string' || typeof n === 'number' ? String(n) : '');
    return screen.root.findAllByType(Text).map((t) => plain(t.props.children)).join(' | ');
  };
  const tap = async (...ids: string[]) => {
    await act(async () => ids.forEach((id) => byId(id)?.props.onPress?.()));
    await calm();
  };
  const kept = (s: ReturnType<typeof memoryStorage>) => JSON.parse(s.data[SETTINGS_KEY]).limits;
  beforeEach(() => jest.useFakeTimers());
  afterEach(async () => {
    await act(async () => screen.unmount());
    jest.useRealTimers();
  });

  it('You has them, off, with a plain warning and no promise about allergies', async () => {
    const storage = await open(<SettingsScreen />, undefined);
    expect(words()).toContain('It can be wrong, so check with the restaurant if it matters.');
    expect(words()).not.toMatch(/allerg/i);
    expect(byId('price-any')?.props.accessibilityState ?? byId('price-any')?.props.on).toBeTruthy();
    await tap('limit-spicy', 'limit-pork'); // two at once: neither is lost
    expect(kept(storage)).toEqual({ food: ['pork', 'spicy'], price: null });
    await tap('price-20');
    await tap('limit-pork');
    expect(kept(storage)).toEqual({ food: ['spicy'], price: 20 });
  });

  it('with data that has no marks, You has only the price', async () => {
    const { limits: _, ...old } = data;
    await open(<SettingsScreen />, undefined, old);
    expect(byId('food-limits')).toBeUndefined();
    expect(byId('price-limits')).toBeDefined();
  });

  it('a pick already on screen gives way to a limit chosen since', async () => {
    const storage = await open(<TodayScreen />, { food: ['pork', 'dairy'], price: 20 }, data, { [SHOWN_KEY]: JSON.stringify({ '2026-12-14#lunch': ['1@A'] }) });
    await calm();
    expect(JSON.parse(storage.data[SHOWN_KEY])['2026-12-14#lunch'][1]).toMatch(/^4@/);
  });

  it('when nothing is left, Today says what is in the way and offers no way round it', async () => {
    await open(<TodayScreen />, { food: ['pork', 'dairy'], price: 15 });
    expect(words()).toContain('Nothing fits today');
    expect(words()).toContain('Places are open at 12:15 PM, but no dish fits your limits: no pork or dairy, and nothing over $15. Nosh keeps to them.');
    expect(byId('go')).toBeUndefined();
  });
});
