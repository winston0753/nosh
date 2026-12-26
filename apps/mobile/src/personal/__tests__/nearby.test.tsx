/** Picking by distance (D070): the walk, borders, forgetting, and the short wait for the phone.  Invented restaurants only. */

import React from 'react';
import { AppState, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import TodayScreen from '../../../app/personal/index';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { areaById, dataIn, type Area } from '../area/areas';
import { acrossBorder, distancesFrom, kmTo, placesFor, walkFactor, walkLabel, walkMinutes, walkNote } from '../area/nearby';
import { findArea } from '../area/phone';
import { useAreaSync } from '../area/useAreaSync';
import { EVENTS_KEY, memoryStorage, type NoshEvent } from '../events';
import MapGuard from '../home/MapGuard';
import { MAP_KEY } from '../map/mapDay';
import { PersonalProvider, usePersonal, type PersonalContextValue } from '../PersonalProvider';
import { rankLunch, type RankInput } from '../rank';
import { EARLY_KEY, SHOWN_KEY } from '../recent';
import { ANNOUNCED_KEY, planReminders } from '../reminder';
import { SETTINGS_KEY } from '../settings';
import type { PilotData, Restaurant } from '../types';

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));

interface Fix {
  coords: { latitude: number; longitude: number; accuracy?: number };
}
let mockPosition: () => Promise<Fix>;
let mockCached: (wanted: { maxAge: number }) => Fix | null;
let mockGranted = true;
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: mockGranted, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: mockGranted })),
  getLastKnownPositionAsync: jest.fn(async (wanted: { maxAge: number }) => mockCached(wanted)),
  getCurrentPositionAsync: jest.fn(() => mockPosition()),
}));

const HERE = { latitude: 37.57, longitude: -122.33 }; // the northwest edge of downtown San Mateo
const DOWNTOWN = areaById('san-mateo-downtown') as Area;
/** A point so many kilometers north of HERE. */
const north = (far: number): [number, number] => [HERE.latitude + far / 111.2, HERE.longitude];
const hours = { mon: [[660, 900]] } as Restaurant['hours'];
const place = (name: string, d: number, far: number | null, area?: string): Restaurant => ({
  name, address: `${name} St`, cuisine: 'x', website: null, hours, offers: [{ d, names: ['x'], price: '18' }],
  ...(area && { area }), ...(far !== null && { at: north(far) }),
});
const pilot = (...restaurants: Restaurant[]): PilotData => ({ ...pilotFixture, restaurants });
// Without distances the order is by how familiar the dish is: 10, then 11, then 12.
const FAR = place('Far Noodles', 10, 1.5); // 25 minutes
const CLOSE = place('Close Broth', 11, 0.3); // 5 minutes
const VAGUE = place('Vague Bowl', 12, null);
const NEXT_DOOR = place('Next Door', 13, 0.1, 'burlingame-millbrae'); // over the border, 2 minutes
const TOO_FAR = place('Too Far', 16, 2.5, 'burlingame-millbrae');
const data = pilot(FAR, CLOSE, VAGUE, NEXT_DOOR, TOO_FAR);

const WK = '2026-12-14#lunch';
const monday = (h = 9, m = 0) => new Date(2026, 11, 14, h, m);
const base: RankInput = { day: 'mon', minute: 735, liked: [], tried: [], skip: [], penalties: {} };
const names = (d: PilotData) => d.restaurants.map((r) => r.name);

describe('the walk', () => {
  /** Kilometers for a walk of exactly so many minutes. */
  const km = (minutes: number) => (minutes / 60) * (4.8 / 1.3);

  it('rounds minutes up, and never says zero', () => {
    expect(walkMinutes(0)).toBe(1);
    expect(walkMinutes(km(5.9))).toBe(6);
    expect(walkMinutes(km(6.1))).toBe(7);
  });

  it('costs nothing up to 10 minutes, half at 30, and no more after that', () => {
    expect([0, 9.9, 19.9, 29.9, 30.1, 300].map((m) => walkFactor(km(m)))).toEqual([1, 1, 0.75, 0.5, 0.5, 0.5]);
    expect(walkFactor(km(10.9))).toBeCloseTo(0.975);
    expect(walkFactor(null)).toBe(0.8);
  });

  it('is said in minutes, then miles, then not at all', () => {
    expect([0.36, km(29.9), km(30.1), 2.25, 5, 5.01, null, undefined].map(walkLabel)).toEqual([
      '6 min walk', '30 min walk', '1.2 mi away', '1.4 mi away', '3.1 mi away', null, null, null,
    ]);
    expect([0.36, 2.25, 6].map(walkNote)).toEqual(['About a 6 minute walk', 'About 1.4 miles away', null]);
  });
});

describe('ranking with distances', () => {
  const distances = distancesFrom(HERE, data.restaurants);
  const order = (d: PilotData, input: Partial<RankInput> = {}) => rankLunch(d, { ...base, ...input }).candidates.map((c) => c.restaurant.name);

  it('without them nothing changes, and no candidate has a distance', () => {
    const plain = rankLunch(data, base);
    expect(rankLunch(data, { ...base, distances: null })).toEqual(plain);
    expect(plain.candidates.some((c) => 'km' in c)).toBe(false);
    expect(plain.candidates[0].restaurant.name).toBe('Far Noodles');
  });

  it('a short walk goes before a long one, and an unknown one in between', () => {
    const same = pilot(...[FAR, VAGUE, CLOSE].map((r) => ({ ...r, offers: FAR.offers })));
    expect(order(same, { distances })).toEqual(['Close Broth', 'Vague Bowl', 'Far Noodles']);
    expect(rankLunch(data, { ...base, distances }).candidates.find((c) => c.restaurant === VAGUE)?.km).toBeNull();
  });

  it('ties: not shown recently first, then the nearer one', () => {
    const twoClose = pilot(place('A', 11, 0.4), place('B', 13, 0.2)); // equally familiar
    const d = distancesFrom(HERE, twoClose.restaurants);
    expect(order(twoClose)).toEqual(['A', 'B']);
    expect(order(twoClose, { distances: d })).toEqual(['B', 'A']);
    // Similarity 0 for both, so only the tie rules are left.
    expect(order(twoClose, { distances: d, liked: [17], recent: [13] })).toEqual(['A', 'B']);
  });
});

describe('which restaurants', () => {
  const here = dataIn(data, DOWNTOWN.id);
  const near = (d: PilotData) => ({ distances: distancesFrom(HERE, d.restaurants), everywhere: d.restaurants });

  it('the area’s own, and those within 2 km across its border', () => {
    expect(names(placesFor({ here, across: [], picks: [], near: near(data) }))).toEqual(['Far Noodles', 'Close Broth', 'Vague Bowl', 'Next Door']);
    expect(placesFor({ here, across: acrossBorder(data, DOWNTOWN), picks: [] })).toBe(here);
  });

  it('keeps the nearer of two with one name, in two areas or in one', () => {
    const chain = [place('Chain', 10, 1), { ...place('Chain', 11, 0.2), address: 'Second St' }, place('Chain', 12, 0.1, 'burlingame-millbrae')];
    const d = pilot(...chain);
    const mine = dataIn(d, DOWNTOWN.id);
    const pick = (more: object) => placesFor({ here: mine, across: [], picks: [], near: near(d), ...more }).restaurants;
    expect(pick({})).toEqual([chain[2]]);
    expect(kmTo(near(d).distances, chain[1])).toBeCloseTo(0.2);
    // The one on screen, or the one a reminder meant, stays.
    expect(pick({ announced: '10@Chain' })).toEqual([chain[0]]);
    expect(pick({ announced: '10@Chain', seen: [chain[1]] })).toEqual([chain[1]]);
    expect(placesFor({ here: mine, across: [], picks: [] })).toBe(mine);
  });

  it('keeps the place of a pick already made across the border, without a position', () => {
    const across = acrossBorder(data, DOWNTOWN);
    expect(across).toEqual([NEXT_DOOR, TOO_FAR]);
    expect(names(placesFor({ here, across, picks: ['13@Next Door'] }))).toEqual([...names(here), 'Next Door']);
  });

  it('a reminder names an area pick as before, or the one already on screen across the border', () => {
    const input = { reminder: { enabled: true, hour: 11, minute: 45 }, now: monday(), data: here, seeds: [], events: [], count: 1 };
    const across = acrossBorder(data, DOWNTOWN);
    expect(planReminders({ ...input, across })).toEqual(planReminders(input));
    expect(planReminders(input)[0].announced).toBe('10@Far Noodles');
    expect(planReminders({ ...input, across, shown: { [WK]: ['13@Next Door'] } })[0].announced).toBe('13@Next Door');
  });
});

describe('asking the phone', () => {
  const ask = () => findArea([DOWNTOWN], data.restaurants, false);
  beforeEach(() => {
    mockGranted = true;
    mockCached = () => null;
  });

  it('gives distances for an exact position only, and never the position', async () => {
    mockPosition = async () => ({ coords: { ...HERE, accuracy: 200 } });
    const found = await ask();
    expect(found).toMatchObject({ kind: 'found', use: DOWNTOWN });
    if (found.kind !== 'found' || !found.distances) throw new Error('no distances');
    expect(Object.keys(found.distances)).toHaveLength(4); // not the one without a point
    expect(kmTo(found.distances, CLOSE)).toBeCloseTo(0.3);
    expect(JSON.stringify(found.distances)).not.toMatch(/37\.|122\./);
    for (const accuracy of [201, undefined]) {
      mockPosition = async () => ({ coords: { ...HERE, accuracy } });
      expect(await ask()).toMatchObject({ kind: 'found', use: DOWNTOWN, distances: null });
    }
  });

  it('an older position still names the area when nothing better comes, without distances', async () => {
    mockCached = ({ maxAge }) => (maxAge > 2 * 60_000 ? { coords: { ...HERE, accuracy: 50 } } : null);
    for (const answer of [async () => Promise.reject(new Error('off')), async () => ({ coords: { ...HERE, accuracy: 3000 } })]) {
      mockPosition = answer;
      expect(await ask()).toMatchObject({ kind: 'found', use: DOWNTOWN, distances: null });
    }
    mockPosition = async () => ({ coords: { ...HERE, accuracy: 20 } });
    expect(await ask()).toMatchObject({ distances: expect.any(Object) });
  });
});

describe('on the phone', () => {
  let me: PersonalContextValue;
  let wake: (() => void)[] = [];
  let screen: ReactTestRenderer | undefined;
  let now = monday();
  const exact = async () => ({ coords: { ...HERE, accuracy: 20 } });
  function Probe() {
    me = usePersonal();
    useAreaSync();
    // As in the app: no home until what is saved has loaded.
    return me.ready ? <TodayScreen /> : null;
  }
  const calm = async () => {
    for (let i = 0; i < 12; i += 1) await act(async () => undefined);
  };
  const wait = async (ms: number) => {
    await act(async () => jest.advanceTimersByTime(ms));
    await calm();
  };
  const front = async () => {
    await act(async () => wake.forEach((f) => f()));
    await calm();
  };
  const FOLLOWING = { id: DOWNTOWN.id, follow: true };
  async function start(saved: Record<string, string> = {}, area: object = FOLLOWING, pilotData = data) {
    const storage = memoryStorage({
      [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [], revealPick: false, area }), ...saved,
    });
    await act(async () => {
      screen = create(
        <PersonalProvider data={{ ok: true, data: pilotData }} storage={storage} clock={() => now}>
          <Probe />
        </PersonalProvider>,
      );
    });
    await calm();
    return storage;
  }
  const byId = (id: string) => screen?.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0];
  const press = async (id: string) => {
    await act(async () => byId(id)?.props.onPress?.());
    await calm();
  };
  /** What VoiceOver says for the pick: restaurant, price, closing time, walk. */
  const pick = () => byId('pick-info')?.props.accessibilityLabel as string | undefined;
  function plain(node: unknown): string {
    if (Array.isArray(node)) return node.map(plain).join('');
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
    return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  }
  const words = () => (screen as ReactTestRenderer).root.findAllByType(Text).map((t) => plain(t.props.children)).join(' | ').replace(/\u00a0/g, ' ');
  const events = (s: ReturnType<typeof memoryStorage>): NoshEvent[] => JSON.parse(s.data[EVENTS_KEY] ?? '[]');

  beforeEach(() => {
    jest.useFakeTimers();
    now = monday();
    mockGranted = true;
    mockCached = () => null;
    mockPosition = exact;
    wake = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
      const f = () => fn('active');
      wake.push(f);
      return { remove: () => (wake = wake.filter((x) => x !== f)) } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
  });
  afterEach(async () => {
    await act(async () => screen?.unmount());
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('shows the pick close by over the border, its walk, and saves its own city and no distance', async () => {
    const storage = await start();
    expect(pick()).toBe('Next Door. $18 · till 3:00 · 2 min walk');
    expect(words()).toContain('$18 · till 3:00 · 2 min walk');
    await press('pick-info');
    expect(words()).toContain('About a 2 minute walk');
    await press('go');
    await wait(5100);
    const [go] = events(storage);
    expect(go).toMatchObject({ action: 'go', pick: { restaurant: 'Next Door', city: 'Burlingame' } });
    const [far] = Object.values(distancesFrom(HERE, [NEXT_DOOR]));
    expect(JSON.stringify(storage.data)).not.toMatch(/"km"|distance|min walk|37\.|122\./);
    expect(JSON.stringify(storage.data)).not.toContain(String(far).slice(0, 6));
  });

  it('an area picked by hand, and a lunch that is tomorrow, are as they were', async () => {
    await start({}, { id: DOWNTOWN.id, follow: false });
    expect(pick()).toBe('Far Noodles. $18 · till 3:00');
    expect(me.nearby).toBe(me.data);
    await act(async () => screen?.unmount());

    now = new Date(2026, 11, 13, 16, 0); // Sunday: the next lunch is Monday's
    await start();
    expect(pick()).toBe('Far Noodles. $18 · till 3:00');
    expect(me.distances).toBeNull();
    expect(me.nearby).toBe(me.data);
  });

  it.each([
    ['following is turned off', () => me.stopFollowing()],
    ['an area is picked by hand', () => me.setArea(DOWNTOWN.id)],
    ['Erase', () => me.eraseAll()],
    [
      'iOS no longer allows it',
      async () => {
        mockGranted = false;
        wake.forEach((f) => f());
      },
    ],
    [
      '30 minutes pass without a new look',
      async () => {
        now = monday(9, 31);
        jest.advanceTimersByTime(30_000);
      },
    ],
  ])('forgets the distances when %s', async (_name, change) => {
    await start();
    expect(me.distances).not.toBeNull();
    await act(async () => {
      await change();
    });
    await calm();
    expect(me.distances).toBeNull();
  });

  it('a late answer brings no distances back', async () => {
    let answer: (f: Fix) => void = () => undefined;
    for (const change of [() => me.stopFollowing(), () => me.eraseAll()]) {
      mockPosition = () => new Promise((done) => (answer = done));
      await start();
      await act(async () => change());
      await act(async () => answer(await exact()));
      await calm();
      expect(me.settings.area.follow).toBe(false);
      expect(me.distances).toBeNull();
      await act(async () => screen?.unmount());
    }
  });

  it('waits for the position before the first pick, but not longer than 2.5 seconds', async () => {
    let answer: (f: Fix) => void = () => undefined;
    mockPosition = () => new Promise((done) => (answer = done));
    const storage = await start();
    expect(words()).toContain('One moment');
    await wait(2400);
    expect(pick()).toBeUndefined();
    expect(storage.data[SHOWN_KEY]).toBeUndefined();
    await wait(200);
    expect(pick()).toBe('Far Noodles. $18 · till 3:00');

    // The answer comes after all: the pick on screen stays, and only the next ones change.
    expect(byId('another')?.props.accessibilityLabel).toBe('Another pick: Beta Broth Noodles');
    await act(async () => answer(await exact()));
    await calm();
    expect(pick()).toBe('Far Noodles. $18 · till 3:00 · 25 min walk');
    expect(byId('another')?.props.accessibilityLabel).toBe('Another pick: Delta Taco Plate');
  });

  it('shows the pick as soon as the position is there, or is refused', async () => {
    let answer: (f: Fix) => void = () => undefined;
    mockPosition = () => new Promise((done) => (answer = done));
    await start();
    await act(async () => answer(await exact()));
    await calm();
    expect(pick()).toContain('Next Door');
    await act(async () => screen?.unmount());
    mockGranted = false;
    await start();
    expect(pick()).toBe('Far Noodles. $18 · till 3:00');
  });

  it('does not wait for a lunch that already has a pick or an answer', async () => {
    mockPosition = () => new Promise(() => undefined);
    const no = { id: 'x', at: '', type: 'response', action: 'not_today', windowKey: WK, dishId: null, restaurant: null };
    const states: [Record<string, string>, string][] = [
      [{ [SHOWN_KEY]: JSON.stringify({ [WK]: ['12@Vague Bowl'] }) }, 'Gamma Rice Bowl'],
      [{ [EVENTS_KEY]: JSON.stringify([no]) }, 'Lunch skipped'],
    ];
    for (const [saved, title] of states) {
      await start(saved);
      expect(words()).toContain(title);
      expect(words()).not.toContain('One moment');
      await act(async () => screen?.unmount());
    }
  });

  it('a pick named by a reminder leads once the reminder has come; before that, distance decides', async () => {
    const saved = { [ANNOUNCED_KEY]: JSON.stringify({ [WK]: '10@Far Noodles' }) };
    now = monday(11, 0);
    await start(saved);
    expect(pick()).toContain('Next Door');
    await act(async () => screen?.unmount());
    now = monday(11, 50);
    mockPosition = () => new Promise(() => undefined);
    await start(saved);
    expect(words()).not.toContain('One moment');
    expect(pick()).toContain('Far Noodles');
    await act(async () => screen?.unmount());
    mockPosition = exact;
    await start(saved);
    expect(pick()).toContain('Far Noodles');
  });

  describe('a pick opened the evening before', () => {
    const evening = () => new Date(2026, 11, 13, 18, 0); // Sunday
    async function theEvening(area: object = FOLLOWING, saved: Record<string, string> = {}) {
      now = evening();
      const storage = await start(saved, area);
      expect(pick()).toBe('Far Noodles. $18 · till 3:00');
      return storage;
    }
    async function theNextDay(storage: ReturnType<typeof memoryStorage>, at = monday()) {
      await act(async () => screen?.unmount());
      now = at;
      await start(storage.data, JSON.parse(storage.data[SETTINGS_KEY]).area);
    }

    it('gives way to a closer one on the day, which then stays and leads the reminder', async () => {
      const storage = await theEvening();
      await theNextDay(storage);
      expect(pick()).toContain('Next Door');
      expect(me.shown[WK]).toEqual(['13@Next Door', '10@Far Noodles']);
      now = monday(9, 31);
      await wait(30_000);
      expect(me.distances).toBeNull();
      expect(pick()).toContain('Next Door');
    });

    it('the same, when the app was never closed', async () => {
      await theEvening();
      now = monday();
      await front();
      expect(pick()).toContain('Next Door');
    });

    it('stays when no position comes, also when one comes later', async () => {
      const storage = await theEvening();
      let answer: (f: Fix) => void = () => undefined;
      mockPosition = () => new Promise((done) => (answer = done));
      await theNextDay(storage);
      expect(words()).toContain('One moment');
      await wait(2500);
      expect(pick()).toBe('Far Noodles. $18 · till 3:00');
      await act(async () => answer(await exact()));
      await calm();
      expect(me.distances).not.toBeNull();
      expect(pick()).toContain('Far Noodles');
    });

    it('stays when its reminder has come, or when the area was picked by hand', async () => {
      const named = { [ANNOUNCED_KEY]: JSON.stringify({ [WK]: '10@Far Noodles' }) };
      let storage = await theEvening(FOLLOWING, named);
      await theNextDay(storage, monday(11, 50));
      expect(pick()).toContain('Far Noodles');
      await act(async () => screen?.unmount());
      storage = await theEvening({ id: DOWNTOWN.id, follow: false });
      expect(storage.data[EARLY_KEY]).toBeUndefined();
      await theNextDay(storage);
      expect(pick()).toBe('Far Noodles. $18 · till 3:00');
    });

    /** A branch at each side of the border; the one across it is close by. */
    const chain = (own: number, over: number) => pilot(place('Chain', own, 1.5), place('Chain', over, 0.1, 'burlingame-millbrae'));

    it('a closer branch of the same restaurant stays too, once it was on screen', async () => {
      now = evening();
      await start({}, FOLLOWING, chain(10, 10));
      expect(pick()).toBe('Chain. $18 · till 3:00');
      now = monday();
      await front();
      expect(pick()).toBe('Chain. $18 · till 3:00 · 2 min walk');
    });

    it('a closer branch with another dish keeps that dish, in the reminder and after a restart too', async () => {
      const pilotData = chain(10, 11);
      now = evening();
      const before = await start({}, FOLLOWING, pilotData);
      expect(words()).toContain('Alpha Noodle Soup');
      await act(async () => screen?.unmount());
      now = monday();
      const storage = await start(before.data, FOLLOWING, pilotData);
      expect(words()).toContain('Beta Broth Noodles');
      const input = { reminder: { enabled: true, hour: 11, minute: 45 }, now, data: dataIn(pilotData, DOWNTOWN.id), seeds: [], events: [], count: 1 };
      expect(planReminders({ ...input, across: me.across, shown: me.shown })[0].announced).toBe('11@Chain');
      await act(async () => screen?.unmount());
      mockPosition = () => new Promise(() => undefined);
      await start(storage.data, FOLLOWING, pilotData);
      expect(words()).toContain('Beta Broth Noodles');
    });

    it('"See the three again" brings back a dish passed the evening before, in its place', async () => {
      const storage = await theEvening();
      await press('another');
      await wait(1000);
      await theNextDay(storage);
      expect(pick()).toContain('Next Door');
      await press('another');
      await wait(1000);
      const third = pick();
      await press('another');
      await wait(1000);
      await press('see-again');
      await wait(1000);
      expect(pick()).toContain('Far Noodles');
      await press('another');
      await wait(1000);
      expect(pick()).toContain('Next Door');
      await press('another');
      await wait(1000);
      expect(pick()).toBe(third);
    });

    it('the same when all three were passed the evening before', async () => {
      const storage = await theEvening();
      for (let i = 0; i < 3; i += 1) {
        await press('another');
        await wait(1000);
      }
      await theNextDay(storage);
      await press('see-again');
      await wait(1000);
      expect(pick()).toContain('Far Noodles');
    });

    it('two picks marked at once are both saved', async () => {
      const storage = await start({
        [SHOWN_KEY]: JSON.stringify({ [WK]: ['10@Far Noodles', '11@Close Broth'] }),
        [EARLY_KEY]: JSON.stringify({ windowKey: WK, picks: ['10@Far Noodles', '11@Close Broth'] }),
      });
      await act(async () => {
        await Promise.all([me.markShown(WK, '11@Close Broth'), me.markShown(WK, '12@Vague Bowl')]);
      });
      expect(JSON.parse(storage.data[SHOWN_KEY])).toEqual(me.shown);
      expect(JSON.parse(storage.data[SHOWN_KEY])[WK]).toContain('12@Vague Bowl');
    });

    it('stays from midnight on when the app is open and has no position', async () => {
      await theEvening();
      now = new Date(2026, 11, 14, 0, 0, 10);
      await wait(30_000);
      await wait(2500);
      expect(pick()).toContain('Far Noodles');
      now = monday();
      await front();
      expect(me.distances).not.toBeNull();
      expect(pick()).toContain('Far Noodles');
    });

    it('Erase while it is being saved leaves nothing', async () => {
      const storage = await theEvening();
      const write = storage.setItem;
      let go: () => void = () => undefined;
      storage.setItem = async (k, v) => {
        await new Promise<void>((done) => (go = done));
        await write(k, v);
      };
      await act(async () => {
        const saving = me.markShown(WK, '11@Close Broth');
        await me.eraseAll();
        go();
        await saving;
      });
      expect(storage.data[EARLY_KEY]).toBeUndefined();
      expect(storage.data[SHOWN_KEY]).toBeUndefined();
    });

    it('is forgotten on Erase', async () => {
      const storage = await theEvening();
      expect(storage.data[EARLY_KEY]).toContain('Far Noodles');
      await act(async () => me.eraseAll());
      expect(storage.data[EARLY_KEY]).toBeUndefined();
    });
  });

  it('waits again when the app comes back for a lunch it has not shown yet', async () => {
    now = new Date(2026, 11, 13, 9, 0); // Sunday, all closed
    await start();
    now = monday();
    mockPosition = () => new Promise(() => undefined);
    await front();
    expect(words()).toContain('One moment');
    await wait(2500);
    expect(pick()).toBe('Far Noodles. $18 · till 3:00');
  });

  it('the pick on screen stays when the distances are forgotten or the app is opened again', async () => {
    const storage = await start();
    expect(pick()).toContain('Next Door');
    now = monday(9, 31);
    await wait(30_000);
    expect(me.distances).toBeNull();
    expect(pick()).toBe('Next Door. $18 · till 3:00');
    await act(async () => screen?.unmount());
    mockPosition = () => new Promise(() => undefined);
    await start(storage.data);
    expect(pick()).toBe('Next Door. $18 · till 3:00');
  });

  it('the branch on screen stays when a nearer one of the same name turns up', async () => {
    let answer: (f: Fix) => void = () => undefined;
    mockPosition = () => new Promise((done) => (answer = done));
    const own = place('Chain', 10, 1);
    await start({}, FOLLOWING, pilot(own, place('Chain', 11, 0.1, 'burlingame-millbrae')));
    await wait(2500);
    await act(async () => answer(await exact()));
    await calm();
    expect(pick()).toBe('Chain. $18 · till 3:00 · 17 min walk');
    expect(me.nearby.ok && me.nearby.data.restaurants).toEqual([own]);
  });

  it('waits also when a timer runs before iOS says that the app is active', async () => {
    now = new Date(2026, 11, 13, 9, 0); // Sunday, all closed
    await start();
    now = monday();
    mockPosition = () => new Promise(() => undefined);
    await wait(30_000);
    expect(words()).toContain('One moment');
    await front();
    await wait(2500);
    expect(pick()).toContain('Far Noodles');
  });

  it('the pick a reminder names leads from the second it comes, not at the next tick', async () => {
    now = new Date(2026, 11, 14, 11, 44, 50);
    const settings = { onboarded: true, seeds: [], revealPick: true, area: FOLLOWING, reminder: { enabled: true, hour: 11, minute: 45 } };
    await start({
      [SETTINGS_KEY]: JSON.stringify(settings),
      [ANNOUNCED_KEY]: JSON.stringify({ [WK]: '10@Far Noodles' }),
    });
    expect(byId('turn-over')).toBeDefined(); // face down, so not shown yet
    expect(me.promised).toBeUndefined();
    now = new Date(2026, 11, 14, 11, 45, 0, 50);
    await wait(10_050);
    expect(me.promised).toBe('10@Far Noodles');
    await press('turn-over');
    expect(pick()).toContain('Far Noodles');
  });

  it('a position being saved when an area is picked by hand leaves no distances behind', async () => {
    let answer: (f: Fix) => void = () => undefined;
    mockPosition = () => new Promise((done) => (answer = done));
    const storage = await start({}, { id: 'burlingame-millbrae', follow: true });
    let saved: () => void = () => undefined;
    const write = storage.setItem;
    storage.setItem = async (k, v) => {
      if (k === SETTINGS_KEY) await new Promise<void>((done) => (saved = done));
      return write(k, v);
    };
    await act(async () => answer({ coords: { latitude: DOWNTOWN.points[0][0], longitude: DOWNTOWN.points[0][1], accuracy: 20 } }));
    await calm(); // the new area is being saved
    let picked: Promise<void> = Promise.resolve();
    await act(async () => {
      picked = me.setArea(DOWNTOWN.id);
    });
    await act(async () => saved());
    await calm();
    storage.setItem = write;
    await act(async () => {
      saved();
      await picked;
    });
    mockPosition = () => new Promise(() => undefined);
    await act(async () => {
      await me.updateSettings({ area: FOLLOWING }); // following again, and no new position yet
    });
    expect(me.distances).toBeNull();
  });

  it('a pick more than 3 km from the area stays when the distances are forgotten', async () => {
    // East of downtown, between it and Foster City: some of the other area’s restaurants are close to the phone.
    const beyond = { ...place('Beyond', 10, 0, 'foster-city'), at: [37.566, -122.276] as [number, number] };
    mockPosition = async () => ({ coords: { latitude: 37.566, longitude: -122.294, accuracy: 20 } });
    await start({}, FOLLOWING, pilot(CLOSE, beyond));
    expect(me.area.id).toBe(DOWNTOWN.id);
    expect(pick()).toContain('Beyond');
    now = monday(9, 31);
    await wait(30_000);
    expect(me.distances).toBeNull();
    expect(pick()).toBe('Beyond. $18 · till 3:00');
  });

  it('a pick at a branch across the border keeps its dish after a restart', async () => {
    const chain = pilot(place('Chain', 10, 1), place('Chain', 11, 0.1, 'burlingame-millbrae'));
    const storage = await start({}, FOLLOWING, chain);
    expect(words()).toContain('Beta Broth Noodles');
    await act(async () => screen?.unmount());
    await start(storage.data, FOLLOWING, chain);
    expect(words()).toContain('Beta Broth Noodles');
    expect(words()).not.toContain('Alpha Noodle Soup');
    const input = { reminder: { enabled: true, hour: 11, minute: 45 }, now, data: dataIn(chain, DOWNTOWN.id), seeds: [], events: [], count: 1 };
    expect(planReminders({ ...input, across: me.across, shown: me.shown })[0].announced).toBe('11@Chain');
  });

  it('does not say that a pick across the border is from the area', async () => {
    await start({}, { id: 'burlingame-millbrae', follow: true });
    expect(me.moved).toBe(true);
    expect(pick()).toContain('Next Door');
    expect(words()).not.toContain('Picks are from');
    await press('another');
    await wait(1000); // the glide
    expect(pick()).toBeDefined();
    expect(pick()).not.toContain('Next Door');
    expect(words()).toContain('Picks are from');
  });

  it('keeps today’s map on screen while it waits', async () => {
    const mapSet = { dayKey: WK, towns: [10, 11] };
    mockPosition = () => new Promise(() => undefined);
    const storage = await start({ [MAP_KEY]: JSON.stringify(mapSet) });
    await wait(100);
    expect(words()).toContain('One moment');
    expect((screen as ReactTestRenderer).root.findAllByType(MapGuard)).toHaveLength(1);
    expect(JSON.parse(storage.data[MAP_KEY])).toEqual(mapSet);
  });
});
