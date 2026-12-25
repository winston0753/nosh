/** Lunch areas: naming a position, keeping picks to one area, and following the phone.  Invented restaurants only. */

import React from 'react';
import { AppState, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { AREAS, areaById, dataIn, picksIn, placeAt, readyAreas, type Area } from '../area/areas';
import { findArea } from '../area/phone';
import { useAreaSync } from '../area/useAreaSync';
import { otherDishes } from '../afterLunch/logic';
import { eventIds, memoryStorage, sessionFor, type NoshEvent } from '../events';
import { appleMapsDirectionsUrl, deliverySearchUrl } from '../links';
import { PersonalProvider, usePersonal, type PersonalContextValue } from '../PersonalProvider';
import { planReminders } from '../reminder';
import { parseSettings, SETTINGS_KEY } from '../settings';
import type { PilotData } from '../types';

let mockPosition: () => Promise<{ coords: { latitude: number; longitude: number; accuracy?: number } }>;
let mockGranted = true;
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: mockGranted, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: mockGranted })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(() => mockPosition()),
}));
const gps = jest.requireMock('expo-location') as Record<string, jest.Mock>;

const at = (latitude: number, longitude: number) => ({ latitude, longitude });
const DOWNTOWN = at(37.5655, -122.3235);
const PALO_ALTO = at(37.4446, -122.1608); // University Ave
const OAKLAND = at(37.804, -122.271);
const need = (id: string) => areaById(id) as Area;
const [first, ...others] = pilotFixture.restaurants;
/** The first restaurant in Palo Alto, the others where old data has them. */
const two: PilotData = { ...pilotFixture, restaurants: [{ ...first, area: 'palo-alto' }, ...others] };

describe('naming a position', () => {
  const name = (lat: number, lon: number) => placeAt(at(lat, lon), []).here?.id ?? null;

  it.each([
    ['san-mateo-downtown', 37.5655, -122.3235],
    ['san-mateo', 37.537, -122.3], // Hillsdale
    ['sf-mission', 37.7599, -122.4148],
    ['sf-north-beach', 37.8003, -122.4102],
    ['sf-financial-district', 37.794, -122.4],
    ['sf-soma', 37.781, -122.3985],
    ['berkeley', 37.8703, -122.268],
    ['oakland-downtown', 37.804, -122.271],
    ['oakland-temescal', 37.8357, -122.2625],
    ['san-jose-downtown', 37.3352, -121.8863],
    ['palo-alto', 37.4446, -122.1608],
    ['walnut-creek', 37.9, -122.061],
    ['san-rafael', 37.9735, -122.531],
    ['napa', 38.2975, -122.2869],
    ['santa-rosa', 38.4404, -122.7141],
  ])('%s', (id, lat, lon) => expect(name(lat, lon)).toBe(id));

  it('is nowhere outside the Bay Area', () => {
    expect(name(34.05, -118.24)).toBeNull(); // Los Angeles
    expect(name(38.58, -121.49)).toBeNull(); // Sacramento
    expect(name(0, 0)).toBeNull();
  });

  it('knows towns whose name another place in California shares', () => {
    expect(name(37.3894, -122.0819)).toBe('mountain-view'); // its downtown
    expect(name(37.4133, -122.0925)).toBe('mountain-view');
    expect(name(38.0098, -122.118)).toBe('martinez'); // beside another Mountain View
    expect(name(37.9161, -122.3108)).toBe('albany-el-cerrito'); // El Cerrito
  });

  it('has one permanent id and a city for each area', () => {
    expect(new Set(AREAS.map((a) => a.id)).size).toBe(AREAS.length);
    for (const a of AREAS) {
      expect(a.id).toMatch(/^[a-z-]+$/);
      expect(a.cities).toContain(a.city);
      expect(a.points.length).toBeGreaterThan(0);
    }
  });

  it('uses the area itself, else one with dishes close by, else none', () => {
    const ready = [need('san-mateo-downtown')];
    expect(placeAt(DOWNTOWN, ready).use?.id).toBe('san-mateo-downtown');
    expect(placeAt(at(37.55, -122.315), ready)).toMatchObject({ here: { id: 'san-mateo' }, use: { id: 'san-mateo-downtown' } });
    expect(placeAt(OAKLAND, ready)).toMatchObject({ here: { id: 'oakland-downtown' }, use: null });
    expect(placeAt(at(34.05, -118.24), ready)).toEqual({ here: null, use: null });
  });
});

describe('dishes by area', () => {
  it('lists only areas with a restaurant that has dishes and hours', () => {
    expect(readyAreas(pilotFixture).map((a) => a.id)).toEqual(['san-mateo-downtown']);
    expect(readyAreas(two).map((a) => a.id)).toEqual(['san-mateo-downtown', 'palo-alto']);
    expect(readyAreas({ ...two, restaurants: [{ ...first, area: 'palo-alto', hours: {} }, ...others] })).toHaveLength(1);
    expect(readyAreas({ ...two, restaurants: [{ ...first, area: 'atlantis' }] })).toEqual([]);
  });

  it('keeps an area to its own restaurants and every dish', () => {
    expect(dataIn(two, 'palo-alto').restaurants.map((r) => r.name)).toEqual(['Alpha Kitchen']);
    expect(dataIn(two, 'palo-alto').dishes).toBe(two.dishes);
    expect(dataIn(pilotFixture, 'san-mateo-downtown')).toBe(pilotFixture);
  });

  it('puts the right city in the links', () => {
    expect(appleMapsDirectionsUrl('1 Example St', 'Palo Alto')).toContain('1%20Example%20St%2C%20Palo%20Alto%2C%20CA');
    expect(appleMapsDirectionsUrl('1 Example St, Menlo Park, CA', 'Palo Alto')).not.toContain('Palo');
    expect(deliverySearchUrl('ubereats', 'X', 'Palo Alto')).toBe('https://www.ubereats.com/search?q=X%20Palo%20Alto');
  });

  it('counts passes and shown picks only where they were', () => {
    const picks = ['10@Alpha Kitchen', '13@Gamma Grill'];
    expect(picksIn(dataIn(two, 'palo-alto'), picks)).toEqual(['10@Alpha Kitchen']);
    // Shown and passed in San Mateo this morning, then on to Palo Alto: the reminder still names a dish.
    const wk = '2026-12-14#lunch';
    const pass = (n: number, dishId: number): NoshEvent => ({
      id: eventIds.another(wk, 0, dishId, 'Gamma Grill') + n, at: '', windowKey: wk, type: 'response', action: 'another', dishId, restaurant: 'Gamma Grill',
    });
    const [plan] = planReminders({
      reminder: { enabled: true, hour: 11, minute: 45 }, now: new Date(2026, 11, 14, 9, 0), data: dataIn(two, 'palo-alto'), seeds: [],
      events: [pass(1, 13), pass(2, 16), pass(3, 14)], shown: { [wk]: ['12@Gamma Grill'] },
    });
    expect(plan.announced).toBe('10@Alpha Kitchen');
  });

  it('finds the dishes of a lunch chosen in another area', () => {
    const go = {
      dishId: 10, dishName: 'x', restaurant: 'Alpha Kitchen', address: 'x', city: 'Palo Alto', website: null, price: null, why: '', isNew: true, minute: 735,
    };
    const twin = { ...first, area: undefined, offers: [{ d: 12, names: ['x'], price: null }] };
    const session = { ...sessionFor([], 'x'), go };
    expect(otherDishes({ ...two, restaurants: [twin, ...two.restaurants] }, session)).toEqual([11, 15]);
  });

  it('reads settings from before areas, and refuses an unknown one', () => {
    const start = { id: 'san-mateo-downtown', follow: false };
    expect(parseSettings('{"onboarded":true}').area).toEqual(start);
    expect(parseSettings('{"area":{"id":"atlantis","follow":"yes"}}').area).toEqual(start);
    expect(parseSettings('{"area":{"id":"palo-alto","follow":true}}').area).toEqual({ id: 'palo-alto', follow: true });
  });
});

describe('asking the phone', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGranted = true;
  });

  it('without `ask`, never shows the question', async () => {
    mockGranted = false;
    expect(await findArea([], [], false)).toEqual({ kind: 'denied' });
    expect(gps.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(gps.getLastKnownPositionAsync).not.toHaveBeenCalled();
  });

  it('gives up on a phone that does not answer or fails', async () => {
    jest.useFakeTimers();
    mockPosition = () => new Promise(() => undefined);
    const slow = findArea([], [], true);
    await jest.advanceTimersByTimeAsync(12_000);
    expect(await slow).toEqual({ kind: 'unknown' });
    jest.useRealTimers();
    mockPosition = async () => Promise.reject(new Error('off'));
    expect(await findArea([], [], true)).toEqual({ kind: 'unknown' });
  });

  it('does not name an area from a rough position', async () => {
    mockPosition = async () => ({ coords: { ...PALO_ALTO, accuracy: 4000 } });
    expect(await findArea([need('palo-alto')], [], true)).toEqual({ kind: 'rough' });
  });

  it('returns names, not coordinates', async () => {
    mockPosition = async () => ({ coords: { ...PALO_ALTO } });
    const found = await findArea([need('palo-alto')], [], true);
    expect(found).toEqual({ kind: 'found', here: need('palo-alto'), use: need('palo-alto'), distances: null });
  });
});

describe('following the phone', () => {
  let me: PersonalContextValue;
  let wake: (s: string) => void;
  let screen: ReactTestRenderer | undefined;
  function Probe() {
    me = usePersonal();
    useAreaSync();
    return <Text>{me.area.name}</Text>;
  }
  const calm = async () => {
    for (let i = 0; i < 10; i += 1) await act(async () => undefined);
  };
  async function start(area: object) {
    const storage = memoryStorage({ [SETTINGS_KEY]: JSON.stringify({ onboarded: true, area }) });
    await act(async () => {
      screen = create(
        <PersonalProvider data={{ ok: true, data: two }} storage={storage}>
          <Probe />
        </PersonalProvider>,
      );
    });
    await calm();
    return storage;
  }
  const saved = (s: ReturnType<typeof memoryStorage>) => JSON.parse(s.data[SETTINGS_KEY]).area;
  const names = () => (me.data.ok ? me.data.data.restaurants.map((r) => r.name) : []);

  beforeEach(() => {
    jest.clearAllMocks();
    mockGranted = true;
    mockPosition = async () => ({ coords: PALO_ALTO });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
      const before = wake;
      wake = (s) => {
        before?.(s);
        fn(s as 'active');
      };
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
  });
  afterEach(async () => {
    await act(async () => screen?.unmount());
    wake = () => undefined;
    jest.restoreAllMocks();
  });

  it('off: the phone is never asked', async () => {
    await start({ id: 'san-mateo-downtown', follow: false });
    await act(async () => wake('active'));
    expect(gps.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(names()).toEqual(['Beta Cafe', 'Gamma Grill']);
  });

  it('on: moves the picks to where the phone is, and says so', async () => {
    const storage = await start({ id: 'san-mateo-downtown', follow: true });
    expect(names()).toEqual(['Alpha Kitchen']);
    expect(me.moved).toBe(true);
    expect(saved(storage)).toEqual({ id: 'palo-alto', follow: true });

    mockPosition = async () => ({ coords: OAKLAND });
    await act(async () => wake('active'));
    await calm();
    expect(me.area.id).toBe('palo-alto');
    expect(me.elsewhere).toBe('in Downtown Oakland');
    expect(JSON.stringify(storage.data)).not.toMatch(/37\.8|37\.4|122\./);
  });

  it('an area picked by hand wins over an answer still on its way', async () => {
    let answer: (v: { coords: typeof PALO_ALTO }) => void = () => undefined;
    mockPosition = () => new Promise((done) => (answer = done));
    const storage = await start({ id: 'san-mateo-downtown', follow: true });
    await act(async () => me.setArea('san-mateo-downtown'));
    await act(async () => answer({ coords: PALO_ALTO }));
    await calm();
    expect(saved(storage)).toEqual({ id: 'san-mateo-downtown', follow: false });
  });

  it('permission gone: the area stays, and it no longer claims to follow', async () => {
    mockGranted = false;
    const storage = await start({ id: 'palo-alto', follow: true });
    expect(me.locationOff).toBe(true);
    expect(me.area.id).toBe('palo-alto');
    expect(gps.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    mockGranted = true; // allowed again in Settings
    await act(async () => wake('active'));
    await calm();
    expect(me.locationOff).toBe(false);
    expect(saved(storage).follow).toBe(true);
  });

  it('back in front during a look: only the newest answer counts', async () => {
    const answers: ((v: { coords: typeof PALO_ALTO }) => void)[] = [];
    mockPosition = () => new Promise((done) => answers.push(done));
    await start({ id: 'san-mateo-downtown', follow: true });
    await act(async () => wake('active'));
    await calm();
    expect(answers).toHaveLength(2);
    await act(async () => answers[1]({ coords: PALO_ALTO }));
    await calm();
    await act(async () => answers[0]({ coords: DOWNTOWN }));
    await calm();
    expect(me.area.id).toBe('palo-alto');
  });

  it('two saves at once both stay', async () => {
    const storage = await start({ id: 'san-mateo-downtown', follow: false });
    await act(async () => {
      await Promise.all([me.updateSettings({ seeds: [10] }), me.setArea('palo-alto')]);
    });
    expect(JSON.parse(storage.data[SETTINGS_KEY])).toMatchObject({ seeds: [10], area: { id: 'palo-alto', follow: false } });
  });

  it('Erase forgets the area, also with an answer still on its way', async () => {
    let answer: (v: { coords: typeof PALO_ALTO }) => void = () => undefined;
    mockPosition = () => new Promise((done) => (answer = done));
    const storage = await start({ id: 'palo-alto', follow: true });
    await act(async () => {
      const erased = me.eraseAll();
      answer({ coords: PALO_ALTO });
      await erased;
    });
    await calm();
    expect(storage.data[SETTINGS_KEY]).toBeUndefined();
    expect(me.settings.area).toEqual({ id: 'san-mateo-downtown', follow: false });
  });
});
