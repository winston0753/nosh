/** The whole Bay Area in one data file (D071): which areas, chains, the picker, moving, and names that repeat.  Invented restaurants only. */

import * as Linking from 'expo-linking';
import React from 'react';
import { AppState, ScrollView, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import TodayScreen from '../../../app/personal/index';
import { manyAreas } from '../__fixtures__/manyAreas';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { otherDishes } from '../afterLunch/logic';
import { AREAS, areaById, dataIn, FIRST_AREA, readyAreas, searchAreas, type Area } from '../area/areas';
import { acrossBorder, distancesFrom, leftBehind, placesFor } from '../area/nearby';
import { findArea } from '../area/phone';
import { useAreaSync } from '../area/useAreaSync';
import { parsePilotData } from '../data';
import { EVENTS_KEY, memoryStorage, sessionFor, type NoshEvent } from '../events';
import { lunchPicks } from '../lunchPicks';
import { buildAtlas } from '../map/atlas';
import { selectDayMap } from '../map/mapDay';
import AreaStep from '../onboarding/AreaStep';
import { PersonalProvider, usePersonal, type PersonalContextValue } from '../PersonalProvider';
import { CHAIN_FACTOR, rankLunch, topPick, type RankInput } from '../rank';
import { putLast, SHOWN_KEY } from '../recent';
import { planReminders } from '../reminder';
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
let mockPosition: () => Promise<{ coords: { latitude: number; longitude: number; accuracy: number } }>;
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(() => mockPosition()),
}));

const need = (id: string) => areaById(id) as Area;
const pointOf = (id: string) => need(id).points[0] as [number, number];
const hours = { mon: [[660, 900]] } as Restaurant['hours'];
/** A restaurant in the middle of its area. */
const place = (name: string, d: number, area = FIRST_AREA, more: Partial<Restaurant> = {}): Restaurant => ({
  name, address: `${name} St`, cuisine: 'x', website: null, hours, offers: [{ d, names: ['x'], price: '18' }], at: pointOf(area),
  ...(area !== FIRST_AREA && { area }), ...more,
});
const pilot = (...restaurants: Restaurant[]): PilotData => ({ ...pilotFixture, restaurants });
const base: RankInput = { day: 'mon', minute: 735, liked: [], tried: [], skip: [], penalties: {} };
const WK = '2026-12-14#lunch';
const monday = (h = 9, m = 0) => new Date(2026, 11, 14, h, m);

describe('the data file', () => {
  const two = pilot(place('A', 10), place('B', 11, 'palo-alto'), place('C', 12, 'berkeley', { hours: {} }));

  it('says which areas can be picked; a file that does not is as before', () => {
    const ids = (ready?: string[]) => readyAreas({ ...two, ...(ready && { ready }) }).map((a) => a.id);
    expect(ids()).toEqual([FIRST_AREA, 'palo-alto']);
    expect(ids(['palo-alto', 'atlantis', 'berkeley', 'oakland-east'])).toEqual(['palo-alto']); // unknown, never open, and empty
  });

  it('a restaurant of an area that is not ready can still be picked across the border', () => {
    const data = { ...pilot(place('A', 10), place('B', 11, 'burlingame-millbrae', { at: [37.567, -122.327] })), ready: [FIRST_AREA] };
    const [latitude, longitude] = pointOf(FIRST_AREA);
    const near = { distances: distancesFrom({ latitude, longitude }, data.restaurants), everywhere: data.restaurants };
    const places = placesFor({ here: dataIn(data, FIRST_AREA), across: [], picks: [], near });
    expect(places.restaurants.map((r) => r.name)).toEqual(['A', 'B']);
  });

  it('reads the new lists, and leaves an old file as it was', () => {
    expect(parsePilotData(pilotFixture)).toEqual({ ok: true, data: pilotFixture });
    const read = parsePilotData({ ...pilotFixture, ready: ['palo-alto', 5], credits: ['Map data by someone'], other: 1 });
    expect(read).toEqual({ ok: true, data: { ...pilotFixture, ready: ['palo-alto'], credits: ['Map data by someone'] } });
    expect(parsePilotData({ ...pilotFixture, ready: 'x', credits: null })).toEqual({ ok: true, data: pilotFixture });
  });
});

describe('chains', () => {
  const chain = { chain: true as const };
  const order = (d: PilotData, input: Partial<RankInput> = {}) => rankLunch(d, { ...base, ...input }).candidates.map((c) => c.restaurant.name);

  it('count for less, and fill in where little else fits', () => {
    const [mine] = rankLunch(pilot(place('X', 10)), base).candidates;
    const [theirs] = rankLunch(pilot(place('X', 10, FIRST_AREA, chain)), base).candidates;
    expect(theirs.score).toBeCloseTo(mine.score * CHAIN_FACTOR);
    // 10 is more familiar than 12, but at a chain.
    expect(order(pilot(place('Chain', 10, FIRST_AREA, chain), place('Own', 12)))).toEqual(['Own', 'Chain']);
    expect(order(pilot(place('Chain', 10, FIRST_AREA, chain)))).toEqual(['Chain']);
  });

  it('go last when nothing eats like a loved dish either', () => {
    const d = pilot(place('Chain', 10, FIRST_AREA, chain), place('Own', 12));
    expect(rankLunch(d, { ...base, liked: [17] }).candidates.every((c) => c.score === 0)).toBe(true);
    expect(order(d, { liked: [17] })).toEqual(['Own', 'Chain']);
  });
});

describe('finding an area', () => {
  const found = (q: string) => searchAreas(AREAS, q).map(({ area, city }) => (city ? `${area.name} (${city})` : area.name));

  it('by its name, a city in it, or its heading', () => {
    expect(found('Tiburon')).toEqual(['Sausalito and Mill Valley (Tiburon)']);
    expect(found('  mill VALLEY ')).toEqual(['Sausalito and Mill Valley']);
    expect(found('SF')).toHaveLength(AREAS.filter((a) => a.city === 'San Francisco').length);
    expect(found('oakland')).toEqual(['Downtown Oakland', 'East Oakland', 'Temescal and Rockridge (Oakland)']);
    expect(found('marin county')).toHaveLength(AREAS.filter((a) => a.group === 'Marin County').length);
    expect(found('san francisco')).toContain('Mission and Bernal Heights'); // the heading says the city
    expect(found('st helena')).toEqual(['Yountville and St. Helena']);
    expect(found('Pácifica')).toEqual(['Pacifica']);
    expect(found('zzz')).toEqual([]);
    expect(found(' ')).toHaveLength(AREAS.length);
  });

  it('puts a city before the rest of the county named after it', () => {
    expect(found('Santa Clara')[0]).toBe('Santa Clara');
    expect(found('Santa Clara')).toContain('Palo Alto and Stanford');
    expect(found('alameda')[0]).toBe('Alameda');
    expect(found('')).toEqual(AREAS.map((a) => a.name)); // nothing typed: in their own order
  });
});

/** Everything below runs once at the size of the whole Bay Area. */
describe('at the size of the whole Bay Area', () => {
  const data = manyAreas();
  const here = dataIn(data, FIRST_AREA);
  const [latitude, longitude] = pointOf(FIRST_AREA);
  const distances = distancesFrom({ latitude, longitude }, data.restaurants);
  const dishes = Object.keys(data.dishes).map(Number);

  it('has the expected size, with names that repeat in an area and across areas', () => {
    expect([data.restaurants.length, readyAreas(data).length, dishes.length]).toEqual([4000, 75, 2500]);
    const branches = data.restaurants.filter((r) => r.name === 'Chain 1');
    expect(branches.length).toBeGreaterThan(new Set(branches.map((r) => r.area)).size);
    expect(new Set(branches.map((r) => r.area)).size).toBeGreaterThan(5);
  });

  it('the pick in front is the first of the ranking', () => {
    const near = placesFor({ here, across: [], picks: [], near: { distances, everywhere: data.restaurants } });
    for (const input of [base, { ...base, liked: dishes.slice(0, 9) }, { ...base, liked: [dishes[4]], recent: dishes.slice(0, 900), distances }]) {
      const { candidates } = rankLunch(near, input);
      expect(topPick(near, input)).toEqual(candidates[0]);
      const later = candidates[40];
      expect(topPick(near, input, ['1@Nowhere', `${later.dishId}@${later.restaurant.name}`])?.dishId).toBe(later.dishId);
    }
  });

  it('three picks are three dishes, also at chains with several branches here', () => {
    const chains = { ...here, restaurants: here.restaurants.filter((r) => r.chain) };
    expect(chains.restaurants.length).toBeGreaterThan(new Set(chains.restaurants.map((r) => r.name)).size);
    const { open } = lunchPicks({ data: chains, windowKey: WK, rank: base, session: sessionFor([], WK), shown: {}, announced: {} });
    expect(new Set(open.map((c) => c.dishId)).size).toBe(3);
  });

  it('the map does not go through every pair of dishes at launch, and its roads agree both ways', () => {
    const locked = new Proxy(data.nb, { ownKeys: () => { throw new Error('went through all of them'); } });
    expect(buildAtlas({ ...here, nb: locked }).places.size).toBe(2500);
    const atlas = buildAtlas(here);
    const ids = dishes.slice(0, 5);
    const roads = atlas.roadsTo(new Set(ids));
    for (const id of dishes.slice(0, 300)) {
      for (const to of ids) expect(roads.get(id)?.get(to) ?? 0).toBe(atlas.likeness(id, to));
    }
  });

  it('after a move the map keeps what you have tried, and shows nothing else that is not served there', () => {
    const before = buildAtlas(here);
    const after = buildAtlas(dataIn(data, 'dublin'));
    const only = [...before.places.values()].filter((p) => p.lunch && !after.places.get(p.dishId)?.lunch).map((p) => p.dishId);
    const history = { tried: only.slice(0, 2), loved: [], last: only[0] };
    const was = selectDayMap(before, history, [], WK, null);
    const now = selectDayMap(after, history, [], WK, was);
    expect(now.towns).toHaveLength(13);
    expect(now.towns).toContain(only[0]);
    for (const id of now.towns) expect(after.places.get(id)?.lunch || history.tried.includes(id)).toBe(true);
    expect(was.towns.some((id) => !now.towns.includes(id))).toBe(true);
  });
});

describe('on the phone', () => {
  let me: PersonalContextValue;
  let wake: (() => void)[] = [];
  let screen: ReactTestRenderer | undefined;
  let now = monday();
  const at = (id: string) => async () => ({ coords: { latitude: pointOf(id)[0], longitude: pointOf(id)[1], accuracy: 20 } });
  function Probe({ children }: { children: React.ReactNode }) {
    me = usePersonal();
    useAreaSync();
    return me.ready ? children : null;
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
  async function start(data: PilotData, area: object, saved: Record<string, string> = {}, child: React.ReactNode = <TodayScreen />) {
    const storage = memoryStorage({ ...saved, [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [], revealPick: false, area }) });
    await act(async () => {
      screen = create(
        <PersonalProvider data={{ ok: true, data }} storage={storage} clock={() => now}>
          <Probe>{child}</Probe>
        </PersonalProvider>,
      );
    });
    await calm();
    return storage;
  }
  const root = () => (screen as ReactTestRenderer).root;
  const all = (id: string) => root().findAll((n) => n.props.testID === id && typeof n.type !== 'string');
  const byId = (id: string): ReactTestInstance | undefined => all(id)[0];
  const press = async (id: string) => {
    await act(async () => byId(id)?.props.onPress?.());
    await calm();
  };
  const type = (q: string) => act(async () => (byId('area-search')?.props.onChangeText as (text: string) => void)(q));
  function plain(node: unknown): string {
    if (Array.isArray(node)) return node.map(plain).join('');
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
    return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  }
  const words = () => root().findAllByType(Text).map((t) => plain((t.props as { children?: React.ReactNode }).children)).join(' | ').replace(/\u00a0/g, ' ');
  const pick = () => byId('pick-info')?.props.accessibilityLabel as string | undefined;
  /** The areas listed, top to bottom. */
  const rows = () => [
    ...new Set(
      root()
        .findAll((n) => typeof n.props.testID === 'string' && AREAS.some((a) => n.props.testID === `area-${a.id}`))
        .map((n) => n.props.testID as string),
    ),
  ];
  const everywhere = pilot(...AREAS.map((a) => place(a.name, 10, a.id)));

  beforeEach(() => {
    jest.useFakeTimers();
    now = monday();
    wake = [];
    mockPosition = at(FIRST_AREA);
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

  describe('the list of areas', () => {
    const byHand = { id: 'berkeley', follow: false };

    it('has a search field and the area in use on top, and one tap picks', async () => {
      await start(everywhere, byHand);
      await press('change-area');
      expect(rows()[0]).toBe('area-berkeley');
      expect(rows()).toHaveLength(AREAS.length); // each of them once
      expect(byId('area-berkeley')?.props.accessibilityState).toEqual({ selected: true });
      expect(byId('area-search')?.props.label).toBe('Find an area');

      await type('tibur');
      expect(rows()).toEqual(['area-sausalito-mill-valley']);
      expect(words()).toContain('Sausalito and Mill Valley | Tiburon');
      expect(byId('area-sausalito-mill-valley')?.props.accessibilityLabel).toBe('Sausalito and Mill Valley, Tiburon');
      expect(byId('area-follow')).toBeUndefined(); // room for the results above the keyboard
      // A tap on a row must not only close the keyboard: every list round it has a say, also the one the sheet was opened from.
      const lists = root().findAllByType(ScrollView).filter((s) => s.findAll((n) => n.props.testID === 'area-sausalito-mill-valley').length > 0);
      expect(lists.map((s) => s.props.keyboardShouldPersistTaps)).toEqual(['handled', 'handled']);
      await press('area-sausalito-mill-valley');
      expect(me.area.id).toBe('sausalito-mill-valley');
    });

    it('says so when no name matches', async () => {
      await start(everywhere, byHand);
      await press('change-area');
      await type('Sacramento');
      expect(rows()).toEqual([]);
      expect(words()).toContain('No area with that name yet.');
      expect(words()).toContain('Other Bay Area towns are listed once Nosh has dishes there.');
      await type('');
      expect(rows()).toHaveLength(AREAS.length);
      expect(byId('area-follow')).toBeDefined();
    });

    it('with twelve or fewer it is as before: no field, and the area in use in its own place', async () => {
      const few = AREAS.slice(0, 12);
      await start(pilot(...few.map((a) => place(a.name, 10, a.id))), { id: few[5].id, follow: false });
      await press('change-area');
      expect(byId('area-search')).toBeUndefined();
      expect(rows()).toEqual(few.map((a) => `area-${a.id}`));
    });

    it('is the same in onboarding', async () => {
      const next = jest.fn();
      await start(everywhere, byHand, {}, <AreaStep height={300} locate={(ready, places) => findArea(ready, places, true)} onNext={next} />);
      await press('area-pick');
      await type('rockridge');
      expect(rows()).toEqual(['area-oakland-temescal']);
      await press('area-oakland-temescal');
      expect(me.area.id).toBe('oakland-temescal');
      expect(next).toHaveBeenCalledTimes(1);
    });
  });

  it('You names the sources, each on its own line', async () => {
    await start({ ...everywhere, credits: ['Places from Example Maps', 'Hours from Example Hours: example.org/copyright'] }, { id: 'berkeley', follow: false });
    expect(words()).toContain('Places from Example Maps | Hours from Example Hours: ');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await press('credit');
    expect(open).toHaveBeenCalledWith('https://example.org/copyright');
    expect(words()).toContain('Data from 2026-01-01.');
    expect(words()).not.toMatch(/San Mateo|downtown/);
  });

  it('two branches in one area: Go saves the address on screen, and the after-lunch dishes are of that branch', async () => {
    const twins = pilot(
      place('Chain', 10, 'berkeley', { address: '1 First St', hours: {} }),
      place('Chain', 10, 'berkeley', { address: '2 Second St', offers: [10, 13].map((d) => ({ d, names: ['x'], price: '18' })) }),
      place('Chain', 10, 'dublin', { address: '3 Third St', offers: [10, 16].map((d) => ({ d, names: ['x'], price: '18' })) }),
    );
    const storage = await start(twins, { id: 'berkeley', follow: false });
    await press('go');
    await wait(5100);
    const events: NoshEvent[] = JSON.parse(storage.data[EVENTS_KEY]);
    expect(events[0]).toMatchObject({ action: 'go', pick: { restaurant: 'Chain', address: '2 Second St', city: 'Berkeley' } });
    expect(otherDishes(twins, sessionFor(events, WK))).toEqual([13]);
  });

  it('where nothing is open, it says so, and another area can be picked', async () => {
    await start(pilot(place('Shut', 10, 'berkeley', { hours: { tue: [[660, 900]] } }), place('Open', 11, 'dublin')), { id: 'berkeley', follow: false });
    expect(words()).toContain('Nothing open');
    await act(async () => me.setArea('dublin'));
    expect(pick()).toContain('Open');
  });

  describe('from one area to the next', () => {
    const home = 'berkeley';
    const work = 'oakland-downtown'; // close enough for `acrossBorder`, too far to walk
    const data = pilot(place('Home 1', 10, home), place('Home 2', 11, home), place('Work 1', 12, work), place('Work 2', 13, work));
    const FOLLOWING = { id: home, follow: true };
    const input = () => ({ reminder: { enabled: true, hour: 11, minute: 45 }, now, data: dataIn(data, me.area.id), across: me.across, shown: me.shown, seeds: [], events: me.events, count: 1 });

    it('knows what it left behind', () => {
      const [latitude, longitude] = pointOf(work);
      const across = acrossBorder(data, need(work));
      expect(across.map((r) => r.name)).toEqual(['Home 1', 'Home 2']);
      expect(leftBehind(across, distancesFrom({ latitude, longitude }, data.restaurants))).toEqual(across);
      expect(leftBehind(across, distancesFrom({ latitude: across[0].at?.[0] ?? 0, longitude: across[0].at?.[1] ?? 0 }, data.restaurants))).toEqual([]);
    });

    it('the pick of the morning gives way at work, in the reminder too, and does not come back', async () => {
      mockPosition = at(home);
      const storage = await start(data, FOLLOWING);
      expect(pick()).toContain('Home 1');
      await press('another');
      await wait(1000);
      expect(pick()).toContain('Home 2');

      mockPosition = at(work);
      now = monday(10);
      await front();
      expect(me.area.id).toBe(work);
      expect(pick()).toContain('Work');
      expect(words()).toContain('Picks are from Downtown Oakland');
      expect(byId('another')).toBeDefined(); // two more to come: the pass at home does not count here
      expect(me.shown[WK][0]).toContain('Work');
      expect(planReminders(input())[0].announced).toBe(me.shown[WK][0]);
      const first = pick()?.split('.')[0];

      now = monday(10, 31);
      await wait(30_000);
      expect(me.distances).toBeNull();
      expect(pick()).toContain(first);

      // Opened again, before the phone has said where it is.
      await act(async () => screen?.unmount());
      mockPosition = () => new Promise(() => undefined);
      await start(data, { id: work, follow: true }, storage.data);
      expect(pick()).toContain(first);
      expect(JSON.parse(storage.data[SHOWN_KEY])[WK]).toHaveLength(3);
    });
  });

  it('puts picks last without losing one', () => {
    const shown = { [WK]: ['1@A', '2@B', '3@A'] };
    expect(putLast(shown, WK, ['1@A'])).toEqual({ [WK]: ['2@B', '3@A', '1@A'] });
    expect(putLast(shown, WK, ['3@A'])).toBe(shown);
  });
});
