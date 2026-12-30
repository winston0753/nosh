/** No dish twice in one lunch, and dishes shown in the past week rest (D055).  Invented data only. */

import React, { useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import TodayScreen from '../../../app/personal/index';
import { EVENTS_KEY, memoryStorage, type NoshEvent } from '../events';
import { PersonalProvider, usePersonal, type PersonalContextValue } from '../PersonalProvider';
import { candidateKey, rankLunch, type RankInput } from '../rank';
import { SHOWN_KEY, addShown, daysBetween, parseShown, pastPicks, recentDishes } from '../recent';
import { firedPicks, mergeAnnounced, planReminders } from '../reminder';
import { SETTINGS_KEY } from '../settings';
import type { DayKey, OpenSpan, PilotData } from '../types';

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));

const DAYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hours = Object.fromEntries(DAYS.map((d) => [d, [[660, 900]]])) as Record<DayKey, OpenSpan[]>;
const place = (name: string, ...ids: number[]) => ({
  name, address: '1 Example St', cuisine: 'Japan', website: null, hours,
  offers: ids.map((d) => ({ d, names: [`Dish ${d}`], price: '10' })),
});
// Dish 1 is served at three restaurants, like chicken teriyaki in the pilot.
const data: PilotData = {
  area: 'Testville',
  built: '2026-01-01',
  restaurants: [place('A', 1), place('B', 1), place('C', 1, 2), place('D', 3), place('E', 4), place('F', 5)],
  dishes: Object.fromEntries(
    [1, 2, 3, 4, 5].map((n) => [n, { name: `Dish ${n}`, country: 'Japan', role: 'main', meal: 'either', desc: 'x', fam: 1 }]),
  ),
  nb: { '1': [[2, 0.29, 'x'], [3, 0.28, 'x'], [4, 0.27, 'x'], [5, 0.26, 'x']] },
};
const base: RankInput = { day: 'mon', minute: 735, liked: [1], tried: [], skip: [], penalties: {} };
const WK = '2026-12-14#lunch';
const none = { shown: {}, announced: {}, events: [] };

describe('within one lunch', () => {
  it('Another removes the dish at every restaurant, not only the one passed', () => {
    const first = rankLunch(data, base);
    expect(first.candidates.filter((c) => c.dishId === 1)).toHaveLength(3);
    expect(first.dishCount).toBe(5);
    const next = rankLunch(data, { ...base, skip: ['1@A'], penalties: { A: 1 } });
    expect(next.candidates.some((c) => c.dishId === 1)).toBe(false);
    expect(next.candidates[0].dishId).toBe(2);
  });
});

describe('a reminder between two slots', () => {
  it('does not name a place that closes within 30 minutes of it', () => {
    const early = { ...place('G', 1), hours: { mon: [[660, 840]] } as PilotData['restaurants'][number]['hours'] };
    const reminder = { enabled: true, hour: 13, minute: 35 }; // rounds to the 1:30 slot
    const plan = planReminders({
      ...none, reminder, now: new Date(2026, 11, 14, 9, 0), seeds: [1], count: 1,
      data: { ...data, restaurants: [early, place('F', 5)] },
    });
    expect(plan[0].announced).toBe('5@F');
  });
});

describe('across days', () => {
  it('a dish eaten at a recent lunch rests, even when Nosh never showed it', () => {
    const ate = (windowKey: string, dishId: number | null): NoshEvent => ({
      id: `${windowKey}:confirm`, at: `${windowKey.slice(0, 10)}T21:00:00.000Z`, windowKey, type: 'confirm',
      outcome: 'ate_other', dishId, dishName: 'x', restaurant: 'E', isNew: true, firstPick: false,
    });
    const events = [ate('2026-12-06#lunch', 3), ate('2026-12-11#lunch', 4), ate('2026-12-12#lunch', null), ate(WK, 5)];
    expect(recentDishes(WK, { ...none, events })).toEqual([4]);
  });

  it('among equal scores, a dish not shown recently comes first', () => {
    const r = rankLunch({ ...data, nb: {} }, { ...base, liked: [9], recent: [1, 2] });
    expect(r.candidates[0].dishId).toBe(3);
  });

  it('a dish shown in the past week scores half, and is still available', () => {
    const r = rankLunch(data, { ...base, recent: [1] });
    expect(r.candidates[0].dishId).toBe(2);
    expect(r.candidates.find((c) => c.dishId === 1)?.score).toBeCloseTo(0.21);
  });

  it('counts tickets shown, reminders and answers, from 1 to 7 days before', () => {
    const pass = {
      id: 'x', at: '', type: 'response', action: 'another', windowKey: '2026-12-11#lunch', dishId: 4, restaurant: 'E',
    } as NoshEvent;
    const recent = recentDishes(WK, {
      shown: { '2026-12-07#lunch': ['1@A'], '2026-12-06#lunch': ['9@Z'], [WK]: ['2@C'], '2026-12-15#lunch': ['8@Z'] },
      announced: { '2026-12-10#lunch': '3@D', '2026-12-15#lunch': '7@Z' },
      events: [pass],
    });
    expect(recent.sort()).toEqual([1, 3, 4]);
  });

  it('counts calendar days across a daylight-saving change', () => {
    expect(daysBetween('2026-10-31#lunch', '2026-11-02#lunch')).toBe(2);
  });

  it('stores each dish once per window, drops old windows, and survives bad data', () => {
    const a = addShown({ '2026-12-01#lunch': ['9@Z'], '2026-12-08#lunch': ['5@F'] }, WK, '1@A');
    expect(a).toEqual({ '2026-12-08#lunch': ['5@F'], [WK]: ['1@A'] });
    expect(addShown(a, WK, '1@A')).toBe(a);
    expect(parseShown('nope')).toEqual({});
    expect(parseShown('{"a":["1@A",2],"c":2}')).toEqual({ a: ['1@A'] });
  });
});

describe('reminders', () => {
  const input = {
    reminder: { enabled: true, hour: 11, minute: 45 }, now: new Date(2026, 11, 14, 9), data, seeds: [1], events: [],
  };

  it('the week’s reminders name different dishes', () => {
    const ids = planReminders(input).map((p) => p.announced?.split('@')[0]);
    expect(new Set(ids).size).toBe(5);
  });

  it('replanning with its own picks as input gives the same plan', () => {
    const p = planReminders(input);
    const announced = Object.fromEntries(p.map((x) => [x.windowKey, x.announced as string]));
    expect(planReminders({ ...input, announced })).toEqual(p);
  });

  it('names the pick Today ranks first, given the same history', () => {
    const shown = { '2026-12-11#lunch': ['1@A', '2@C'] };
    const past = { ...none, shown };
    const top = rankLunch(data, { ...base, recent: recentDishes(WK, past), turn: { date: '2026-12-14', ...pastPicks(WK, past) } }).candidates[0];
    expect(planReminders({ ...input, shown })[0].announced).toBe(candidateKey(top.dishId, top.restaurant.name));
  });

  it('a dish named by a reminder that already fired rests', () => {
    const p = planReminders({ ...input, now: new Date(2026, 11, 14, 12), announced: { [WK]: '1@A' } });
    expect(p[0].windowKey).toBe('2026-12-15#lunch');
    expect(p[0].announced).toBe('4@E');
  });
});

describe('reminders and answers before they fire', () => {
  const reminder = { enabled: true, hour: 11, minute: 45 };
  const now = new Date(2026, 11, 14, 9);
  const input = { reminder, now, data, seeds: [1], events: [] as NoshEvent[] };
  const pass = (dishId: number, restaurant: string) =>
    ({ id: `p${dishId}`, at: '', type: 'response', action: 'another', windowKey: WK, dishId, restaurant }) as NoshEvent;

  it('a cancelled reminder does not rest the dish it would have named', () => {
    const prev = { [WK]: '4@E', '2026-12-15#lunch': '5@F' };
    const events = [
      pass(1, 'A'),
      { id: 'n', at: '', type: 'response', action: 'not_today', windowKey: WK, dishId: null, restaurant: null } as NoshEvent,
    ];
    const plan = planReminders({ ...input, events, announced: prev });
    const next = mergeAnnounced(prev, plan, reminder, now);
    expect(next[WK]).toBeUndefined();
    // Replanning the next morning keeps Tuesday's pick: it does not change on screen.
    const tue = planReminders({ ...input, events, announced: next, now: new Date(2026, 11, 15, 9) });
    expect(tue[0].announced).toBe(next['2026-12-15#lunch']);
  });

  it('sends no reminder once all three picks were passed', () => {
    const p = planReminders({ ...input, events: [pass(1, 'A'), pass(2, 'C'), pass(3, 'D')] });
    expect(p[0].windowKey).toBe('2026-12-15#lunch');
  });

  it('names the pick already on screen, or nothing specific if it cannot be ranked then', () => {
    expect(planReminders({ ...input, shown: { [WK]: ['3@D'] } })[0].announced).toBe('3@D');
    const closed = { ...input.data.restaurants[0], name: 'Closed', hours: {} };
    const data = { ...input.data, restaurants: [...input.data.restaurants, closed] };
    expect(planReminders({ ...input, data, shown: { [WK]: ['9@Closed'] } })[0].announced).toBeNull();
  });

  it('turning the reminder off keeps only the picks already named', () => {
    const prev = { '2026-12-11#lunch': '1@A', [WK]: '2@C', '2026-12-15#lunch': '3@D' };
    expect(mergeAnnounced(prev, [], reminder, now)).toEqual({ '2026-12-11#lunch': '1@A' });
  });

  it('a reminder from 3 PM on fires the day before its lunch', () => {
    const late = { ...reminder, hour: 16, minute: 0 };
    const prev = { [WK]: '1@A', '2026-12-15#lunch': '2@C' };
    expect(Object.keys(firedPicks(prev, late, now))).toEqual([WK]);
  });
});

describe('Today screen', () => {
  let ctx: PersonalContextValue | undefined;
  function Probe() {
    const v = usePersonal();
    useEffect(() => {
      ctx = v;
    });
    return null;
  }
  const settings = (extra = {}) => ({
    [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [1], revealPick: false, ...extra }),
  });
  async function open(storage: ReturnType<typeof memoryStorage>, day: number): Promise<ReactTestRenderer> {
    let r: ReactTestRenderer | undefined;
    const clock = () => new Date(2026, 11, day, 9);
    await act(async () => {
      r = create(
        <PersonalProvider data={{ ok: true, data }} storage={storage} clock={clock}>
          <TodayScreen />
          <Probe />
        </PersonalProvider>,
      );
    });
    await act(async () => undefined);
    return r as ReactTestRenderer;
  }
  const another = (r: ReactTestRenderer) => press(r, 'another');
  const press = async (r: ReactTestRenderer, id: string) => {
    await act(async () => {
      r.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0].props.onPress?.();
    });
    await act(async () => {
      jest.advanceTimersByTime(700); // the glide to the next pick
    });
    for (let i = 0; i < 3; i += 1) await act(async () => undefined);
  };

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows three different dishes, and leads with another dish the next day', async () => {
    const storage = memoryStorage(settings());
    const mon = await open(storage, 14);
    await another(mon);
    await another(mon);
    expect(parseShown(storage.data[SHOWN_KEY])).toEqual({ [WK]: ['1@A', '3@D', '2@C'] });
    await act(async () => mon.unmount());

    const tue = await open(storage, 15);
    expect(parseShown(storage.data[SHOWN_KEY])['2026-12-15#lunch']).toEqual(['4@E']);
    await act(async () => tue.unmount());
  });

  it('"See the three again" repeats the same dishes in the same order', async () => {
    const storage = memoryStorage(settings());
    const r = await open(storage, 14);
    for (let i = 0; i < 3; i += 1) await another(r);
    await press(r, 'see-again');
    for (let i = 0; i < 3; i += 1) await another(r);
    const passed = JSON.parse(storage.data[EVENTS_KEY]).filter((e: { action: string }) => e.action === 'another');
    expect(passed.map((e: { dishId: number }) => e.dishId)).toEqual([1, 3, 2, 1, 3, 2]);
    await act(async () => r.unmount());
  });

  it('a replanned reminder does not change the pick on screen', async () => {
    const storage = memoryStorage(settings());
    const r = await open(storage, 14);
    await act(async () => {
      await ctx?.saveAnnounced({ [WK]: '5@F' });
    });
    expect(parseShown(storage.data[SHOWN_KEY])).toEqual({ [WK]: ['1@A'] });
    await act(async () => r.unmount());
  });

  it('reopening the same lunch keeps the same pick', async () => {
    const storage = memoryStorage(settings());
    for (let i = 0; i < 2; i += 1) {
      const r = await open(storage, 14);
      await act(async () => r.unmount());
    }
    expect(parseShown(storage.data[SHOWN_KEY])).toEqual({ [WK]: ['1@A'] });
  });

  it('a face-down pick is not counted as shown', async () => {
    const storage = memoryStorage(settings({ revealPick: true }));
    const r = await open(storage, 14);
    expect(storage.data[SHOWN_KEY]).toBeUndefined();
    await act(async () => r.unmount());
  });

  it('Erase clears the list', async () => {
    const storage = memoryStorage(settings());
    const r = await open(storage, 14);
    expect(storage.data[SHOWN_KEY]).toBeDefined();
    await act(async () => {
      await ctx?.eraseAll();
    });
    expect(storage.data[SHOWN_KEY]).toBeUndefined();
    expect(ctx?.shown).toEqual({});
    await act(async () => r.unmount());
  });
});
