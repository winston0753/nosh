/** Today and the after-lunch questions against the small server: undo, stale picks, no connection, sign-out in the middle. */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { Alert, AppState } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { pilotFixture } from '../../personal/__fixtures__/pilotFixture';
import { areaById, type Area, type Point } from '../../personal/area/areas';
import { memoryStorage } from '../../personal/events';
import { currentLunchWindow, type LunchWindow } from '../../personal/mealWindow';
import { AREA, FakeServer, FAR_AREA, HERE, lunchPlan, NEXT_AREA } from '../__fixtures__/fakeServer';
import { ANSWERS_KEY } from '../answers';
import type { ServerApi } from '../api';
import { GOES_KEY, TODAY_KEY } from '../cache';
import { useServerCacheGuard } from '../queries';
import { useAnswers, type KeptAnswers } from '../useAnswers';
import { useServerMeals, type ServerMeals } from '../useServerMeals';
import { useServerSettings, type ServerSettings } from '../useServerSettings';
import { REPLACED_NOTE, useServerToday, type ServerToday } from '../useServerToday';

const NOON = new Date(2026, 0, 5, 12, 0); // a Monday
const KEY = '2026-01-05#lunch';
const PAST = '2026-01-04#lunch';

interface Props {
  user: string | null;
  position: Point | null;
  area: Area;
  lunch: LunchWindow;
  holding: boolean;
  revealOn: boolean;
  reminded: boolean;
}
let server: FakeServer;
let storage: ReturnType<typeof memoryStorage>;
let client: QueryClient;
let renderer: ReactTestRenderer | null;
let props: Props;
let alerts: jest.SpyInstance;
let front: ((s: string) => void)[];
let today: ServerToday;
let meals: ServerMeals;
let settings: ServerSettings;
let gone: boolean;
let answersNow: KeptAnswers;

const apis = new Map<string, ServerApi>();
const apiOf = (user: string) => {
  if (!apis.has(user)) apis.set(user, server.api(user));
  return apis.get(user) as ServerApi;
};
const onReveal = jest.fn();

function Probe(p: Props) {
  const api = p.user === null ? null : apiOf(p.user);
  useServerCacheGuard(p.user === null ? 'signed-out' : 'signed-in', p.user, storage);
  const a = useAnswers(api, p.user, storage);
  const t = useServerToday({
    api, userId: p.user, data: pilotFixture, area: p.area, lunch: p.lunch, now: new Date(), holding: p.holding, position: p.position, reminded: p.reminded,
    reveal: { enabled: p.revealOn, revealedWindow: null }, onReveal, storage, answers: a,
  });
  const m = useServerMeals({
    api, userId: p.user, events: t?.events ?? [], accepted: t?.accepted ?? [], answers: a, now: new Date(), busy: t?.busy ?? false, run: t?.run ?? (async () => false), toToday: jest.fn(), toMap: jest.fn(),
  });
  const s = useServerSettings(api, p.user);
  React.useEffect(() => {
    gone = t === null;
    if (t) today = t;
    if (s) settings = s;
    meals = m;
    answersNow = a;
  });
  return null;
}
const element = () => (
  <QueryClientProvider client={client}>
    <Probe {...props} />
  </QueryClientProvider>
);
const pass = (ms = 50) => act(async () => jest.advanceTimersByTimeAsync(ms));
async function open(more: Partial<Props> = {}) {
  props = { ...props, ...more };
  await act(async () => {
    if (renderer) renderer.update(element());
    else renderer = create(element());
  });
  await pass();
}
/** Closes the app; what is in storage stays. */
async function close() {
  await act(async () => renderer?.unmount());
  renderer = null;
  client.clear();
  client = new QueryClient();
}
const does = async (work: () => unknown, ms = 50) => {
  await act(async () => {
    work();
  });
  await pass(ms);
};
/** The dish on the card. */
const dish = () => ('pick' in today.view ? today.view.pick?.dishId : undefined);
const answers = () => server.sent('POST', /responses/).map((c) => c.body?.response);

beforeEach(() => {
  jest.useFakeTimers({ now: NOON });
  server = new FakeServer();
  server.install();
  apis.clear();
  storage = memoryStorage();
  client = new QueryClient();
  renderer = null;
  gone = false;
  settings = undefined as unknown as ServerSettings;
  props = { user: 'user-a', position: HERE, area: areaById(AREA) as Area, lunch: currentLunchWindow(NOON), holding: false, revealOn: false, reminded: false };
  alerts = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  front = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    front.push(fn as (s: string) => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
  onReveal.mockClear();
});
afterEach(async () => {
  await close();
  await jest.advanceTimersByTimeAsync(60_000); // a request under way ends, so that the next test's answers need not wait for it
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the pick', () => {
  it('is the near one, chosen on the phone; no position is sent or saved', async () => {
    await open();
    expect(today.view).toMatchObject({ kind: 'pick', next: null, last: false, pick: { dishId: 11, why: 'Something new for you.' } });
    expect('pick' in today.view && today.view.pick?.km).toBeCloseTo(0.2, 1);
    expect(today).toMatchObject({ canChangeTime: false, minute: 735, index: 0, deck: [11], problem: null });
    const everything = JSON.stringify(server.calls) + (await storage.getItem(TODAY_KEY));
    expect(everything).not.toMatch(/37\.5|122\.3|"km"|latitude|location/);
  });
  it('is the server’s own without a position, and asks for no options', async () => {
    await open({ position: null });
    expect(dish()).toBe(90);
    expect(server.sent('POST', /options/)).toHaveLength(0);
    expect('pick' in today.view && today.view.pick).not.toHaveProperty('km');
  });
  it('for tomorrow does not count from where the phone is now', async () => {
    await open({ lunch: currentLunchWindow(new Date(2026, 0, 5, 16, 0)) });
    expect(dish()).toBe(90);
    expect(server.calls.find((c) => /sessions$/.test(c.path))?.body?.meal_window_key).toBe('2026-01-06#lunch');
  });
  it('waits while the phone looks for its place', async () => {
    await open({ holding: true });
    expect(today.view.kind).toBe('waiting');
    expect(server.sent('POST', /./)).toHaveLength(0);
    await open({ holding: false });
    expect(dish()).toBe(11);
  });
  it('still comes when the options fail', async () => {
    server.faults = [{ path: /options/, how: { status: 500, body: {} } }];
    await open();
    expect(dish()).toBe(90);
  });
  it('stays face down until it is turned over', async () => {
    await open({ revealOn: true });
    expect(today.view.kind).toBe('facedown');
    await does(() => today.turnOver());
    expect(today.view.kind).toBe('pick');
    expect(onReveal).toHaveBeenCalledWith(KEY);
  });
  it('follows a move to another area until the lunch is answered, and stays for one next door', async () => {
    server.offerings.push({ ...server.offerings[0], id: 'burl', dish: 13, area: NEXT_AREA }, { ...server.offerings[0], id: 'far-off', dish: 13, area: FAR_AREA });
    await open({ position: null });
    await open({ area: areaById(NEXT_AREA) as Area });
    expect(server.account().sessions[0].area).toBe(NEXT_AREA);
    expect(dish()).toBe(90);
    await open({ area: areaById(FAR_AREA) as Area });
    expect(dish()).toBe(13);
    expect(today.note).toBeNull(); // the user moved it
  });
  it('says that the server is waking up', async () => {
    server.delay = 6000;
    await open();
    expect(today).toMatchObject({ slow: false, view: { kind: 'waiting' } });
    await pass(4000);
    expect(today).toMatchObject({ slow: true, problem: null });
    await pass(20_000);
    expect(today.slow).toBe(false);
    expect(dish()).toBe(11);
  });
});

describe('a pick from the evening before (D070)', () => {
  const EVENING = new Date(2026, 0, 4, 20, 0);
  /** The server's own best, far away: in the evening the phone does not count from where it is. */
  const before = async (look = false) => {
    jest.setSystemTime(EVENING);
    await open({ lunch: currentLunchWindow(EVENING) });
    expect(dish()).toBe(90);
    if (look) await does(() => today.seen());
    await close();
    jest.setSystemTime(NOON);
  };
  const morning = (more: Partial<Props> = {}) => open({ lunch: currentLunchWindow(NOON), ...more });

  it('gives way to a closer one on the day, without a word', async () => {
    await before(true);
    await morning();
    expect(dish()).toBe(11);
    expect(today).toMatchObject({ note: null, index: 0 });
    await does(() => today.seen());
    // From then on it stays, wherever the phone goes.
    await does(() => today.retry());
    expect(server.sent('POST', /options/).filter((c) => c.body?.repick)).toHaveLength(1);
  });
  it('is not on screen while the closer one is looked for', async () => {
    await before();
    server.delay = 500;
    await morning();
    expect(today.view.kind).toBe('waiting');
    await pass(2000);
    expect(dish()).toBe(11);
  });
  it.each([
    ['its reminder has come', { reminded: true }],
    ['the phone’s position is not known', { position: null }],
  ])('stays when %s', async (_, more) => {
    await before();
    await morning(more);
    expect(dish()).toBe(90);
    expect(server.calls.some((c) => c.body?.repick)).toBe(false);
  });
  it('stays once it was on screen that day', async () => {
    await before();
    await morning({ position: null });
    await does(() => today.seen());
    await open({ position: HERE });
    await does(() => today.retry());
    expect(dish()).toBe(90);
  });
});

describe('Another', () => {
  it('gives three picks and then the end', async () => {
    await open();
    await does(() => today.pass());
    expect(today).toMatchObject({ index: 1, deck: [11, 12], view: { kind: 'pick', last: false } });
    await does(() => today.pass());
    expect(today.view).toMatchObject({ kind: 'pick', last: true });
    await does(() => today.pass());
    expect(today.view).toEqual({ kind: 'third' });
    expect(await today.seeAgain()).toBe(false);
    expect(answers()).toEqual(['another', 'another', 'another']);
    expect(today.session.anotherCount).toBe(3);
  });
  it('is one answer on a double tap, and when the reply is lost', async () => {
    await open();
    server.faults = [{ path: /responses/, how: 'lost' }];
    await does(() => {
      today.pass();
      today.pass();
    }, 5000);
    expect(server.account().sessions[0].proposals.filter((p) => p.answer)).toHaveLength(1);
    expect(today.index).toBe(1);
    expect(alerts).not.toHaveBeenCalled();
  });
  it('keeps the pick, and says so, when there is no connection', async () => {
    await open();
    server.offline = true;
    let saved: boolean | null = null;
    await does(() => today.pass().then((v) => (saved = v)), 5000);
    expect(saved).toBe(false);
    expect(dish()).toBe(11);
    expect(alerts).toHaveBeenCalledWith('No connection', expect.any(String));
    server.offline = false;
    await does(() => today.pass());
    expect(today.index).toBe(1);
  });
  it('catches up with an answer given on another device', async () => {
    await open();
    const p = server.account().sessions[0].proposals[0];
    await server.api().respond(p.id, 'another');
    await does(() => today.go(), 6000);
    expect(today).toMatchObject({ index: 1, deck: [11, 90], note: null, view: { kind: 'pick' } });
    expect(alerts).not.toHaveBeenCalled();
  });
  it('says what got in the way when nothing is left, and can raise the price for this lunch', async () => {
    server.offerings = server.offerings.slice(0, 2).map((o) => (o.id === 'far' ? { ...o, cents: 2900 } : o));
    await open();
    await does(() => today.pass());
    expect(today.view).toMatchObject({ kind: 'closed', hasPasses: false, canTryLater: false });
    expect(today.nothingFits).toEqual({
      words: 'What got in the way: your price limit and opening hours.', holiday: false, raise: { label: 'Look up to $30, just today', cents: 3000 },
    });
    await does(() => today.raisePrice());
    expect(dish()).toBe(90);
    expect(today.index).toBe(1);
  });
  it('does not call a pick from a price raise a replacement', async () => {
    server.offerings = server.offerings.map((o) => ({ ...o, cents: 2900 }));
    server.offerings.push({ ...server.offerings[0], id: 'cheap', dish: 13, cents: 1500 });
    await open();
    expect(dish()).toBe(13);
    server.withdraw('cheap');
    await does(() => today.retry());
    expect(today.view.kind).toBe('closed');
    await does(() => today.raisePrice());
    expect(today).toMatchObject({ note: null, view: { kind: 'pick' } });
    expect(dish()).toBe(11); // the near one, chosen on the phone from the dearer ones
    expect(server.sent('POST', /price-raise/)[0].body).toEqual({ price_limit_cents: 3000, offering_id: 'near' });
  });
});

describe('Go and Not today', () => {
  it('waits out the undo, and says Going only when the server does', async () => {
    await open();
    server.delay = 1000;
    await does(() => today.go(), 4900);
    expect(today.view).toMatchObject({ kind: 'leaving', undoLeft: 1, committing: false });
    expect(answers()).toEqual([]);
    await pass(400);
    expect(today.view).toMatchObject({ kind: 'leaving', committing: true });
    await pass(1000);
    expect(today.view).toMatchObject({ kind: 'going', go: { dishId: 11, restaurant: 'near House', address: '1 near House St', price: '15', minute: 735 } });
    expect(server.sent('POST', /responses/)[0].body).toEqual({ response: 'go', client_event_id: expect.stringMatching(/^proposal-\d+:go$/) });
  });
  it('sends nothing after undo, or when the app closes first', async () => {
    await open();
    await does(() => today.go(), 2000);
    await does(() => today.undoGo(), 10_000);
    expect(dish()).toBe(11);
    await does(() => today.notToday(), 2000);
    expect(today.view.kind).toBe('skipped');
    expect(today.undo).toMatchObject({ action: 'not_today', left: 3, saving: false });
    await does(() => today.undoNotToday());
    expect(today.view.kind).toBe('pick');
    await does(() => today.go(), 1000);
    await close();
    await pass(10_000);
    expect(answers()).toEqual([]);
  });
  it('takes the first of two answers tapped at once', async () => {
    await open();
    await does(() => {
      today.go();
      today.notToday();
      today.pass();
    }, 6000);
    expect(answers()).toEqual(['go']);
    expect(today.view.kind).toBe('going');
  });
  it('looks again later when the lunch changed during the undo', async () => {
    await open();
    await does(() => today.go(), 1000);
    await open({ lunch: currentLunchWindow(new Date(2026, 0, 5, 16, 0)) });
    expect(dish()).toBe(90);
    await pass(120_000);
    server.withdraw('far');
    await does(() => front.forEach((f) => f('active')));
    expect(dish()).toBe(11);
    expect(answers()).toEqual([]);
  });
  it('ends the lunch with Not today', async () => {
    await open();
    await does(() => today.notToday(), 5500);
    expect(today).toMatchObject({ view: { kind: 'skipped', pick: null }, undo: null, session: { state: 'skipped' } });
    let undone = true;
    await does(() => today.undoNotToday().then((v) => (undone = v)));
    expect(undone).toBe(false);
  });
  it('shows another pick with a line when the dish is gone', async () => {
    await open();
    await does(() => today.go(), 1000);
    server.withdraw('near');
    await pass(5000);
    expect(dish()).toBe(12);
    expect(today).toMatchObject({ note: REPLACED_NOTE, index: 0 });
    expect(alerts).not.toHaveBeenCalled();
    await does(() => today.seeNote());
    expect(today.note).toBeNull();
  });
  it('shows no Going without a connection, and finds a Go that did arrive', async () => {
    await open();
    server.faults = [{ path: /responses/, times: 3, how: 'lost' }];
    await does(() => today.go(), 12_000);
    expect(today.view.kind).toBe('pick');
    expect(alerts).toHaveBeenCalledTimes(1);
    await does(() => today.retry(), 200);
    // With everything the card showed, which the server no longer tells.
    expect(today.view).toMatchObject({ kind: 'going', go: { dishId: 11, address: '1 near House St', price: '15' } });
    expect(server.account().sessions[0].proposals.filter((p) => p.answer)).toHaveLength(1);
  });
  it('shows a Go from another device with what the server tells', async () => {
    await open();
    await close();
    storage = memoryStorage();
    const p = server.account().sessions[0].proposals[0];
    await server.api().respond(p.id, 'go');
    await open();
    await pass(200);
    expect(today.view).toMatchObject({ kind: 'going', go: { dishId: 11, restaurant: 'near House', address: '1 near House St' } });
  });
  it('remembers the way out on this phone', async () => {
    await open();
    await does(() => today.go(), 5500);
    await does(() => today.handoff('takeout'));
    await close();
    await open();
    expect(today.view).toMatchObject({ kind: 'going', go: { price: '15' } });
    expect(today.session.handoffs).toMatchObject([{ mode: 'takeout' }]);
  });
});

describe('without a connection', () => {
  it('says so and can try again', async () => {
    server.offline = true;
    await open();
    await pass(5000);
    expect(today).toMatchObject({ view: { kind: 'waiting' }, problem: { kind: 'offline', title: 'No connection' } });
    server.offline = false;
    await does(() => today.retry());
    expect(today.problem).toBeNull();
    expect(dish()).toBe(11);
  });
  it('still shows the last pick, for its own lunch only', async () => {
    await open();
    await close();
    server.offline = true;
    await open();
    await pass(5000);
    expect(dish()).toBe(11);
    expect(today.problem?.body).toContain('the last pick Nosh loaded');
    await close();
    await open({ lunch: currentLunchWindow(new Date(2026, 0, 6, 12, 0)) });
    await pass(5000);
    expect(today.view.kind).toBe('waiting');
  });
  it('looks again when the app comes back to the front', async () => {
    await open();
    await pass(120_000);
    server.withdraw('near');
    await does(() => front.forEach((f) => f('active')));
    expect(dish()).toBe(12);
    expect(today.note).toBe(REPLACED_NOTE);
  });
});

describe('accounts', () => {
  it('says that the sign-in has ended', async () => {
    await open();
    server.expired.add('user-a');
    await does(() => today.go(), 6000);
    expect(alerts).toHaveBeenCalledWith('You’re signed out', expect.any(String));
    expect(today.view.kind).toBe('pick');
    expect(today.problem?.kind).toBe('signed_out');
  });
  it('drops a Go that waits when the user signs out, and the saved lunch', async () => {
    await open();
    await does(() => today.go(), 1000);
    await does(() => client.clear()); // AuthProvider's part
    await open({ user: null });
    await pass(10_000);
    expect(gone).toBe(true);
    expect(answers()).toEqual([]);
    expect(await storage.getItem(TODAY_KEY)).toBeNull();
  });
  it('keeps an answer that comes back after sign-out out of the cache', async () => {
    await open();
    server.delay = 2000;
    await does(() => today.pass(), 2500);
    await open({ user: null });
    client.clear();
    await pass(10_000);
    expect(client.getQueryCache().getAll().filter((q) => q.state.data !== undefined)).toEqual([]);
    expect(await storage.getItem(TODAY_KEY)).toBeNull();
    expect(alerts).not.toHaveBeenCalled();
  });
  it('never shows one account’s lunch to the next', async () => {
    server.past(PAST, 'far');
    await open();
    await does(() => today.pass());
    await open({ user: 'user-b' });
    await pass(200);
    expect(today).toMatchObject({ index: 0, pending: null });
    expect(today.session.anotherCount).toBe(0);
    expect(await storage.getItem(TODAY_KEY)).toContain('"userId":"user-b"');
  });
});

describe('after lunch', () => {
  const ask = async () => {
    server.past(PAST, 'near');
    await open();
    expect(today.pending).toMatchObject({ windowKey: PAST, go: { dishId: 11 } });
    await does(() => meals.open(PAST), 1000);
  };
  it('asks, saves both answers and keeps the journal', async () => {
    await ask();
    expect(meals.step).toBe('ate');
    await does(() => meals.ate(), 1000);
    expect(meals.step).toBe('enjoy');
    expect(today.pending).toBeNull();
    await does(() => meals.enjoy(true), 1000);
    expect(meals.step).toBe('payoff');
    expect(meals.journal).toMatchObject([{ dishId: 11, outcome: 'ate_pick', isNew: true, enjoyed: true }]);
    expect(today.taste.liked).toContain(11);
  });
  it('waits for the day of the lunch, whatever the server would take', async () => {
    jest.setSystemTime(new Date(2026, 0, 5, 16, 0));
    const TOMORROW = '2026-01-06#lunch';
    server.past(TOMORROW, 'near');
    await open({ lunch: currentLunchWindow(new Date()) });
    expect(today.view.kind).toBe('going');
    expect(meals.open(TOMORROW)).toBe(false);
    // The day after is the next one's turn; the clock then goes back a day, as on a flight.
    jest.setSystemTime(new Date(2026, 0, 6, 0, 5));
    await open();
    await does(() => expect(meals.open(TOMORROW)).toBe(true), 1000);
    expect(meals.step).toBe('ate');
    jest.setSystemTime(new Date(2026, 0, 5, 23, 0));
    await open();
    await does(() => meals.ate(), 1000);
    expect(server.sent('POST', /meals$/)).toHaveLength(0);
    expect(alerts).toHaveBeenCalledWith('Could not save', expect.any(String));
  });
  it('shows no reminder line for a lunch that is still to come', async () => {
    server.past('2026-01-06#lunch', 'near');
    await open();
    expect(today.pending).toBeNull();
  });
  it('opens a link to a lunch once the lunches are there, and forgets one without a Go', async () => {
    server.past(PAST, 'near');
    server.delay = 500;
    await open();
    await does(() => expect(meals.open(PAST)).toBe(true));
    expect(meals.step).toBeNull();
    await pass(3000);
    expect(meals.step).toBe('ate');
    await close();
    await open();
    await does(() => expect(meals.open(KEY)).toBe(true));
    await pass(3000);
    expect(meals.step).toBeNull();
    expect(meals.open(KEY)).toBe(false);
    await does(() => today.go(), 9000);
    expect(today.view.kind).toBe('going');
    expect(meals.step).toBeNull(); // the old link does not ask about it now
  });
  it('can save an answer to today’s Go also when the lunches could not be loaded', async () => {
    await open();
    server.faults = [{ path: /pending/, times: 3, how: 'offline' }];
    await does(() => today.go(), 12000);
    expect(today.view.kind).toBe('going');
    await does(() => meals.open(KEY), 1000);
    await does(() => meals.ate(), 1000);
    expect(alerts).not.toHaveBeenCalled();
    expect(meals.step).toBe('enjoy');
    expect(server.account().journal).toMatchObject([{ outcome: 'ate_pick', meal_window_key: KEY }]);
  });
  it('takes one answer from a double tap, also across two questions', async () => {
    await ask();
    await does(() => {
      meals.ate();
      meals.didntGo();
    });
    expect(server.sent('POST', /meals$/)).toHaveLength(1);
    await does(() => meals.enjoy(false), 1000); // the second question has only just appeared
    expect(meals.step).toBe('enjoy');
  });
  it('saves another dish by number or in the user’s words', async () => {
    await ask();
    await does(() => meals.chooseOther(), 1000);
    expect(meals).toMatchObject({ step: 'other', others: [12, 91] });
    expect(meals.otherDishes.map((d) => d.name)).toEqual(['Gamma Rice Bowl', 'Kappa Stew']);
    await does(() => meals.type('  Soup of the day '));
    await does(() => meals.saveTyped(), 1000);
    expect(server.account().journal).toMatchObject([{ outcome: 'ate_other', dish: null, dish_name: 'Soup of the day' }]);
    expect(meals.journal).toMatchObject([{ dishId: null, dishName: 'Soup of the day' }]);
  });
  it('corrects the whole answer, with one key for every try', async () => {
    await ask();
    await does(() => meals.ate(), 1000);
    await does(() => meals.enjoy(true), 1000);
    server.faults = [{ path: /corrections/, times: 3, how: 'lost' }];
    const fix = () => meals.correct(PAST, { outcome: 'ate_other', dish_id: 12 }, false);
    await does(fix, 5000);
    await does(fix, 1000);
    const keys = server.sent('POST', /corrections/).map((c) => c.body?.key);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(meals.journal).toMatchObject([{ dishId: 12, enjoyed: false }]);
    await does(() => meals.correct(PAST, { outcome: 'didnt_go' }, null), 1000);
    expect(meals.journal).toEqual([]);
  });
});

describe('an answer that cannot be sent yet (D078)', () => {
  const ask = async (offering = 'near') => {
    server.past(PAST, offering);
    await open();
    await does(() => meals.open(PAST), 1000);
  };
  const stored = () => JSON.parse(storage.data[ANSWERS_KEY] ?? '{}') as Record<string, unknown[]>;
  const sentMeals = () => server.sent('POST', /meals$/);
  const sentEnjoyment = () => server.sent('POST', /enjoyment/);

  it('shows as the answer, survives a restart, and is sent exactly once', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    expect(meals.step).toBe('enjoy');
    expect(today.pending).toBeNull();
    // What only the server can know is not made up.
    expect(meals.journal).toMatchObject([{ dishId: 11, restaurant: 'near House', isNew: false, enjoyed: null, kept: true }]);
    expect(alerts).not.toHaveBeenCalled();
    expect(server.account().journal).toEqual([]);

    await close();
    await open();
    expect(today.history).toBe('loading');
    await pass(3000);
    expect(today.history).toBe('missing');
    expect(meals.journal).toMatchObject([{ dishId: 11, kept: true }]);

    await close();
    server.offline = false;
    await open();
    await pass(2000);
    expect(sentMeals()).toHaveLength(1);
    expect(server.account().journal).toMatchObject([{ outcome: 'ate_pick', enjoyment_answered: false }]);
    expect(meals.journal).toHaveLength(1);
    expect(meals.journal[0]).toMatchObject({ dishId: 11, isNew: true });
    expect(meals.journal[0]).not.toHaveProperty('kept');
    expect(storage.data[ANSWERS_KEY]).toBeUndefined();
    await close();
    await open();
    await pass(700_000);
    expect(sentMeals()).toHaveLength(1);
  });
  it('sends both answers in order, and a skipped one too', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    await does(() => meals.enjoy(null), 5000);
    expect(meals.step).toBe('payoff');
    await close();
    server.offline = false;
    await open();
    await pass(2000);
    expect(server.calls.filter((c) => c.method === 'POST' && /meals/.test(c.path)).map((c) => [c.path.replace(/meal-\d+/, ':id'), c.body])).toEqual([
      ['/v1/meals', { proposal_id: expect.any(String), outcome: 'ate_pick' }],
      ['/v1/meals/:id/enjoyment', { enjoyed: null }],
    ]);
    expect(server.account().journal).toMatchObject([{ enjoyment_answered: true, enjoyed: null }]);
    expect(stored()).toEqual({});
  });
  it('keeps only the enjoyment when the server has the first answer', async () => {
    await ask();
    await does(() => meals.ate(), 1000);
    expect(stored()).toEqual({});
    server.offline = true;
    await does(() => meals.enjoy(true), 5000);
    expect(stored()['user-a']).toMatchObject([{ answer: null, meal: { id: server.account().journal[0].id }, enjoyment: { enjoyed: true } }]);
    expect(meals.journal).toMatchObject([{ isNew: true, enjoyed: true, kept: true }]);
    server.offline = false;
    await does(() => front.forEach((f) => f('active')), 2000);
    expect(server.account().journal).toMatchObject([{ enjoyed: true }]);
    expect(sentMeals()).toHaveLength(1);
    expect(sentEnjoyment()).toHaveLength(1);
  });
  it('is on the phone before it is sent, and a lost reply makes no second meal', async () => {
    await ask();
    let before: string | undefined;
    const fetch = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (/meals$/.test(url) && init?.method === 'POST') before ??= storage.data[ANSWERS_KEY];
      return fetch(url, init);
    }) as typeof fetch;
    server.faults = [{ path: /meals$/, method: 'POST', how: 'hang' }, { path: /meals$/, method: 'POST', how: 'lost', times: 3 }];
    await does(() => meals.ate());
    expect(before).toContain('ate_pick');
    await close(); // the app is stopped in the middle of the request
    await pass(25_000);
    await open();
    await pass(5000); // all three tries arrive, and no reply comes back
    expect(server.account().journal).toHaveLength(1);
    expect(stored()['user-a']).toHaveLength(1);
    await pass(20_000);
    expect(server.account().journal).toHaveLength(1);
    expect(stored()).toEqual({});
    expect(alerts).not.toHaveBeenCalled();
  });
  it('does not say "not sent yet" during a quick request, and does when it takes long', async () => {
    await ask();
    server.delay = 1000;
    await does(() => meals.ate(), 500);
    expect(today.session).toBeDefined();
    expect(meals.session?.confirm).toMatchObject({ unsent: 'sending', isNew: false });
    await pass(2500);
    expect(meals.session?.confirm).toMatchObject({ isNew: true });
    expect(meals.session?.confirm?.unsent).toBeUndefined();
    server.delay = 4000;
    await does(() => meals.enjoy(true), 2000);
    expect(meals.session?.enjoy?.unsent).toBe('kept');
  });
  it('is dropped, and the user told once, when the server will never take it', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    await does(() => meals.enjoy(true), 1000);
    server.account().sessions = []; // the data was erased on another phone
    server.offline = false;
    await does(() => front.forEach((f) => f('active')), 2000);
    expect(alerts).toHaveBeenCalledTimes(1);
    expect(alerts).toHaveBeenCalledWith('Your answer was not saved', expect.stringContaining('beta Broth Noodles at near House'));
    expect(stored()).toEqual({});
    expect(meals.journal).toEqual([]);
    expect(meals.step).toBeNull();
    await pass(700_000);
    expect(alerts).toHaveBeenCalledTimes(1);
    expect(sentMeals()).toHaveLength(1);
  });
  it.each([
    ['the server fails', { status: 500, body: { code: 'internal_error' } }],
    ['something on the way answers for it', { status: 404, body: { detail: 'Not Found' } }],
    ['there are too many requests', { status: 429, body: { code: 'rate_limited' } }],
    ['the sign-in has run out', { status: 401, body: { detail: 'Token has expired' } }],
  ])('stays when %s', async (_, how) => {
    await ask();
    server.faults = [{ path: /meals$/, method: 'POST', how }];
    await does(() => meals.ate(), 1000);
    expect(alerts).not.toHaveBeenCalled();
    expect(stored()['user-a']).toHaveLength(1);
    await pass(16_000);
    expect(server.account().journal).toHaveLength(1);
    expect(stored()).toEqual({});
  });
  it('waits longer after each failure, and one lunch that fails does not hold up the next', async () => {
    const before = server.past('2026-01-03#lunch', 'far');
    await ask();
    server.faults = [{ path: /meals$/, method: 'POST', how: { status: 500, body: {} }, times: Infinity }];
    await does(() => meals.ate());
    const times: number[] = [];
    for (let s = 0; s < 3600; s += 5) {
      const n = sentMeals().length;
      await pass(5000);
      if (sentMeals().length > n) times.push(s);
    }
    expect(times).toEqual([10, 40, 100, 220, 520, 1120, 1720, 2320, 2920, 3520]);
    // The second answer goes out at once although the first still fails.
    server.faults = [{ path: /meals$/, method: 'POST', how: { status: 500, body: {} } }];
    await does(() => meals.open('2026-01-03#lunch'), 1000);
    await does(() => meals.ate(), 1000);
    expect(server.account().journal).toMatchObject([{ proposal_id: before.id }]);
    expect(stored()['user-a']).toHaveLength(1);
  }, 30_000);
  it('goes out soon after any other request gets through', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 60_000);
    server.offline = false;
    await does(() => settings.saveFoodLimits([]), 6000);
    expect(server.account().journal).toHaveLength(1);
  });
  it('has one sender at a time', async () => {
    await ask();
    server.delay = 1000;
    await does(() => meals.ate());
    await does(() => front.forEach((f) => f('active')));
    await does(() => front.forEach((f) => f('active')), 8000);
    expect(sentMeals()).toHaveLength(1);
  });
  it('shows what the server has when another phone answered first, and keeps quiet about the other dish', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    await does(() => meals.enjoy(true), 5000);
    server.offline = false;
    const proposal = server.account().sessions.find((s) => s.key === PAST)?.proposals[0].id as string;
    await server.api().confirmMeal(proposal, { outcome: 'ate_other', dish_id: 12 });
    await does(() => front.forEach((f) => f('active')), 2000);
    expect(meals.journal).toMatchObject([{ dishId: 12, outcome: 'ate_other', enjoyed: null }]);
    expect(meals.step).toBe('enjoy'); // asked about the dish the server has
    expect(sentEnjoyment()).toHaveLength(0);
    expect(stored()).toEqual({});
    expect(alerts).not.toHaveBeenCalled();
  });
  it('does not put an enjoyment of typed words on a dish that another phone named', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.chooseOther(), 1000);
    await does(() => meals.type('Soup of the day'));
    await does(() => meals.saveTyped(), 5000);
    await does(() => meals.enjoy(true), 5000);
    server.offline = false;
    const proposal = server.account().sessions.find((s) => s.key === PAST)?.proposals[0].id as string;
    await server.api().confirmMeal(proposal, { outcome: 'ate_other', dish_id: 12 });
    await does(() => front.forEach((f) => f('active')), 2000);
    expect(server.account().journal).toMatchObject([{ dish: { id: 12 }, enjoyment_answered: false }]);
    expect(sentEnjoyment()).toHaveLength(0);
    expect(meals.step).toBe('enjoy');
  });
  /** Typed and enjoyed without a connection; the server knows the words as another name of Kappa Stew. */
  const alias = async () => {
    await ask();
    server.offline = true;
    await does(() => meals.chooseOther(), 1000);
    await does(() => meals.type('groundnut stew'));
    await does(() => meals.saveTyped(), 5000);
    await does(() => meals.enjoy(true), 5000);
    server.offline = false;
    server.aliases = { 'groundnut stew': 91 };
  };
  it('sends both answers when this phone made the meal, also under another name of the dish', async () => {
    await alias();
    server.delay = 300;
    const shown: (boolean | null | undefined)[] = [];
    await does(() => front.forEach((f) => f('active')), 0);
    for (let i = 0; i < 40; i += 1) {
      await pass(50);
      shown.push(meals.journal[0]?.enjoyed);
    }
    expect(shown.every((e) => e === true)).toBe(true); // never gone from the screen in between
    expect(server.account().journal).toMatchObject([{ dish: { id: 91 }, enjoyed: true }]);
    expect([sentMeals().length, sentEnjoyment().length]).toEqual([1, 1]);
    expect(stored()).toEqual({});
  });
  it('is not in doubt when the phone could not write down that the server has the meal', async () => {
    await alias();
    const { setItem } = storage;
    storage.setItem = async (k, v) => (k === ANSWERS_KEY ? Promise.reject(new Error('Full')) : setItem(k, v));
    await does(() => front.forEach((f) => f('active')), 60_000);
    expect([sentMeals().length, sentEnjoyment().length]).toEqual([1, 1]);
    expect(server.account().journal).toMatchObject([{ dish: { id: 91 }, enjoyed: true }]);
  });
  it.each([
    ['sends the enjoyment when the words are the dish’s name', 'kappa stew', true],
    ['leaves it out when they are another name', 'groundnut stew', false],
  ])('after a lost reply, %s', async (_, typed, sent) => {
    await ask();
    server.aliases = { 'groundnut stew': 91 };
    server.faults = [{ path: /meals$/, method: 'POST', how: 'lost' }];
    server.delay = 1000;
    await does(() => meals.chooseOther(), 2000);
    await does(() => meals.type(typed));
    await does(() => meals.saveTyped(), 500);
    await does(() => meals.enjoy(true), 10_000);
    expect(sentMeals()).toHaveLength(2);
    expect(server.account().journal).toMatchObject([{ dish: { id: 91 }, enjoyment_answered: sent }]);
    expect(stored()).toEqual({});
  });
  it('sends the enjoyment that was answered while the first answer was on its way', async () => {
    await ask();
    server.delay = 1000;
    await does(() => meals.ate(), 500);
    expect(meals.step).toBe('enjoy');
    await does(() => meals.enjoy(true), 200);
    expect(sentMeals()).toHaveLength(0); // still on its way
    await pass(5000);
    expect(server.account().journal).toMatchObject([{ outcome: 'ate_pick', enjoyed: true }]);
    expect([sentMeals().length, sentEnjoyment().length]).toEqual([1, 1]);
    expect(stored()).toEqual({});
  });
  it('sends nothing, and keeps the entry, when the erasing begins during a request', async () => {
    await ask();
    server.delay = 1000;
    await does(() => meals.ate(), 500);
    await does(() => meals.enjoy(true), 200);
    answersNow.hold();
    await pass(700_000);
    expect([sentMeals().length, sentEnjoyment().length]).toEqual([0, 0]); // broken off on its way
    expect(stored()['user-a']).toMatchObject([{ answer: { outcome: 'ate_pick' }, enjoyment: { enjoyed: true } }]);
    expect(alerts).not.toHaveBeenCalled();
  });
  describe('when a try has just failed and its repeat is due', () => {
    /** Every request for a meal that left the phone, also one that did not arrive. */
    const left = () => (globalThis.fetch as jest.Mock).mock.calls.filter(([url, init]) => /meals$/.test(String(url)) && init?.method === 'POST').length;
    const failed = async () => {
      await ask();
      server.faults = [{ path: /meals$/, method: 'POST', how: 'offline' }];
      await does(() => meals.ate(), 200);
      expect(left()).toBe(1);
    };
    it('is not repeated after the account has left, and stays on the phone', async () => {
      await failed();
      await open({ user: null });
      await pass(60_000);
      expect(left()).toBe(1);
      expect(stored()['user-a']).toMatchObject([{ answer: { outcome: 'ate_pick' }, meal: null }]);
      expect(alerts).not.toHaveBeenCalled();
      await does(() => client.clear());
      await open({ user: 'user-a' });
      await pass(2000);
      expect(left()).toBe(2);
      expect(server.account().journal).toHaveLength(1);
    });
    it.each([['long after', 60_000], ['at once', 0]])('is not repeated while the account is being erased, and goes out once on the way back (%s)', async (_, ms) => {
      await failed();
      const goOn = answersNow.hold();
      if (ms) await pass(ms);
      expect(left()).toBe(1);
      expect(stored()['user-a']).toHaveLength(1);
      await does(goOn, 300);
      expect(left()).toBe(2);
      await pass(60_000);
      expect(left()).toBe(2);
      expect(server.account().journal).toHaveLength(1);
      expect(stored()).toEqual({});
      expect(alerts).not.toHaveBeenCalled();
    });
  });
  it('stays when it was broken off, also if it had arrived, and a second time does no harm', async () => {
    await ask();
    server.faults = [{ path: /meals$/, method: 'POST', how: 'lost' }];
    await does(() => meals.ate(), 200);
    const goOn = answersNow.hold();
    await pass(1000);
    expect(server.account().journal).toHaveLength(1);
    expect(stored()['user-a']).toHaveLength(1);
    await does(goOn, 2000);
    expect(server.account().journal).toHaveLength(1);
    expect(stored()).toEqual({});
    expect(alerts).not.toHaveBeenCalled();
  });
  it('keeps to the usual pauses when the phone cannot remove what the server has', async () => {
    await ask();
    const { removeItem } = storage;
    storage.removeItem = async () => Promise.reject(new Error('Broken'));
    server.delay = 300;
    await does(() => meals.ate(), 600_000);
    // At once, then after 15 s, 30 s, 1, 2 and 5 minutes.
    expect(sentMeals()).toHaveLength(6);
    expect(server.account().journal).toHaveLength(1);
    storage.removeItem = removeItem;
    await pass(600_000);
    expect(stored()).toEqual({});
  });
  it('is found later when the phone’s storage could not be read at the start', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    await close();
    server.offline = false;
    const { getItem } = storage;
    storage.getItem = async (k) => (k === ANSWERS_KEY ? Promise.reject(new Error('Broken')) : getItem(k));
    await open();
    await pass(5000);
    expect(sentMeals()).toHaveLength(0);
    storage.getItem = getItem;
    await pass(15_000);
    expect(server.account().journal).toHaveLength(1);
    expect(stored()).toEqual({});
  });
  it('is not taken, and the user told, while nobody knows which pick it is about', async () => {
    await open();
    await does(() => today.go(), 6000);
    await close();
    // Saved by a version from before D078, without the number of the pick.
    const saved = JSON.parse(storage.data[TODAY_KEY]) as { day: { goId?: string } };
    delete saved.day.goId;
    storage.data[TODAY_KEY] = JSON.stringify(saved);
    server.offline = true;
    await open();
    await pass(3000);
    await does(() => meals.open(KEY), 1000);
    await does(() => meals.ate(), 1000);
    expect(alerts).toHaveBeenCalledWith('Could not save', expect.any(String));
    expect(meals.step).toBe('ate');
    expect(stored()).toEqual({});
    // It looked for the lunches again, so the next try works.
    server.offline = false;
    await does(() => meals.ate(), 3000);
    await does(() => meals.ate(), 1000);
    expect(server.account().journal).toMatchObject([{ meal_window_key: KEY }]);
  });
  it('takes the first of two answers on the phone', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    await close();
    await open();
    // Without the lunches and without a Go of today, only the kept answer knows of this lunch.
    await does(() => meals.open(PAST), 3000);
    expect(meals.step).toBe('enjoy');
    await does(() => answersNow.keep({ ...answersNow.list[0], answer: { outcome: 'didnt_go' } }));
    expect(stored()['user-a']).toMatchObject([{ answer: { outcome: 'ate_pick' } }]);
  });
  it('sends the user’s own words as typed, and lets the server name the dish', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.chooseOther(), 1000);
    await does(() => meals.type(' kappa stew '));
    await does(() => meals.saveTyped(), 5000);
    await does(() => meals.enjoy(false), 1000);
    expect(meals.journal).toMatchObject([{ dishId: null, dishName: 'kappa stew', outcome: 'ate_other', enjoyed: false }]);
    server.offline = false;
    await does(() => front.forEach((f) => f('active')), 2000);
    expect(meals.journal).toMatchObject([{ dishId: 91, dishName: 'Kappa Stew', enjoyed: false }]);
  });
  it('can be given to today’s Go after a start without a connection', async () => {
    await open();
    await does(() => today.go(), 6000);
    await close();
    server.offline = true;
    await open();
    await pass(3000);
    expect(today.view.kind).toBe('going');
    await does(() => expect(meals.open(KEY)).toBe(true), 1000);
    await does(() => meals.ate(), 5000);
    expect(meals).toMatchObject({ step: 'enjoy', partial: true });
    server.offline = false;
    await pass(20_000);
    expect(server.account().journal).toMatchObject([{ meal_window_key: KEY, outcome: 'ate_pick' }]);
  });
  describe('to today’s Go, after 3 PM and without a connection', () => {
    const at = async (...time: [day: number, hour: number, minute: number]) => {
      await close();
      jest.setSystemTime(new Date(2026, 0, ...time));
      server.offline = true;
      await open({ lunch: currentLunchWindow(new Date()) });
      await pass(3000);
    };
    it('can be given, and arrives', async () => {
      await open();
      await does(() => today.go(), 6000);
      expect(storage.data[GOES_KEY]).not.toMatch(/37\.5|122\.3|"km"|latitude|longitude|token|@/);
      await at(5, 15, 5);
      expect(today.pending).toMatchObject({ windowKey: KEY, go: { restaurant: 'near House' } });
      await does(() => expect(meals.open(KEY)).toBe(true), 1000);
      await does(() => meals.ate(), 5000);
      await does(() => meals.enjoy(true), 5000);
      expect(meals.step).toBe('payoff');
      server.offline = false;
      await pass(60_000);
      expect(server.account().journal).toMatchObject([{ meal_window_key: KEY, outcome: 'ate_pick', enjoyed: true }]);
      expect(alerts).not.toHaveBeenCalled();
      // The next start without a connection does not ask again.
      await at(5, 16, 0);
      expect(today.pending).toBeNull();
    });
    it('also when tomorrow’s Go has been given in between', async () => {
      await open();
      await does(() => today.go(), 6000);
      await close();
      jest.setSystemTime(new Date(2026, 0, 5, 16, 0));
      await open({ lunch: currentLunchWindow(new Date()) });
      await does(() => today.go(), 6000);
      await at(5, 17, 0);
      expect(today.view.kind).toBe('going');
      expect(today.pending?.windowKey).toBe(KEY);
      await does(() => meals.open(KEY), 1000);
      await does(() => meals.didntGo(), 3000);
      expect(stored()['user-a']).toMatchObject([{ windowKey: KEY, answer: { outcome: 'didnt_go' } }]);
    });
    it('ends with its day, and with the sign-out', async () => {
      await open();
      await does(() => today.go(), 6000);
      const saved = storage.data[GOES_KEY];
      await at(6, 0, 5);
      expect(today.pending).toBeNull();
      storage.data[GOES_KEY] = saved;
      await at(5, 15, 5);
      expect(today.pending).not.toBeNull();
      await open({ user: null });
      expect(storage.data[GOES_KEY]).toBeUndefined();
      await open({ user: 'user-a' });
      await pass(3000);
      expect(today.pending).toBeNull();
    });
    it('is not about a Go that never arrived, when another phone went for another dish', async () => {
      await open();
      server.faults = [{ path: /responses/, times: 3, how: 'offline' }];
      await does(() => today.go(), 12_000);
      const first = server.account().sessions[0].proposals[0];
      const other = await server.api().respond(first.id, 'another');
      await server.api().respond(other.next_proposal?.id as string, 'go');
      await does(() => today.retry(), 3000);
      expect(today.view).toMatchObject({ kind: 'going', go: { dishId: 90 } });
      expect(storage.data[GOES_KEY] ?? '').not.toContain(first.id);
      await at(5, 15, 5);
      expect(today.pending).toBeNull();
    });
    it('can be given when the reply to Go was lost but it arrived', async () => {
      await open();
      server.faults = [{ path: /responses/, times: 3, how: 'lost' }];
      await does(() => today.go(), 12_000);
      await does(() => today.retry(), 3000);
      await at(5, 15, 5);
      expect(today.pending).toMatchObject({ windowKey: KEY, go: { dishId: 11 } });
    });
    it('gives way to what the server says', async () => {
      await open();
      await does(() => today.go(), 6000);
      await at(5, 15, 5);
      server.account().sessions = []; // erased on another phone
      server.offline = false;
      await does(() => today.retry(), 3000);
      expect(today.pending).toBeNull();
    });
  });
  it('keeps the enjoyment when the account leaves and comes back during the request', async () => {
    await ask();
    server.aliases = { 'groundnut stew': 91 };
    server.delay = 3000;
    await does(() => meals.chooseOther(), 1000);
    await does(() => meals.type('groundnut stew'));
    await does(() => meals.saveTyped(), 100);
    await does(() => client.clear());
    await open({ user: null });
    await open({ user: 'user-a' });
    await does(() => meals.open(PAST), 1000);
    await does(() => meals.enjoy(true), 30_000);
    expect(server.account().journal).toMatchObject([{ dish: { id: 91 }, enjoyed: true }]);
    expect([sentMeals().length, sentEnjoyment().length]).toEqual([1, 1]);
    expect(stored()).toEqual({});
    expect(meals.journal).toMatchObject([{ dishId: 91, enjoyed: true }]);
  });
  it('shows an answer that was taken while the account was away', async () => {
    await ask();
    server.delay = 3000;
    await does(() => meals.ate(), 100);
    await does(() => client.clear());
    await open({ user: null });
    await open({ user: 'user-a' });
    await pass(30_000);
    expect(sentMeals()).toHaveLength(1);
    expect(meals.journal).toMatchObject([{ dishId: 11 }]);
    expect(meals.journal[0]).not.toHaveProperty('kept');
    expect(today.pending).toBeNull();
  });
  it('is not taken, and the user told why, when the server would never take the typed name', async () => {
    await ask();
    await does(() => meals.chooseOther(), 1000);
    await does(() => meals.type('x'.repeat(121)));
    await does(() => meals.saveTyped(), 1000);
    expect(alerts).toHaveBeenCalledWith('Could not save', 'That name is too long. Please use up to 120 characters.');
    expect(meals).toMatchObject({ step: 'other', typed: 'x'.repeat(121) });
    expect(stored()).toEqual({});
    expect(sentMeals()).toHaveLength(0);
  });
  it('belongs to its account: another one neither sees nor sends it, and signing in again does', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    await does(() => client.clear());
    await open({ user: null });
    server.offline = false;
    await pass(700_000);
    expect(sentMeals()).toHaveLength(0);
    await does(() => client.clear());
    await open({ user: 'user-b' });
    await pass(700_000);
    expect(meals.journal).toEqual([]);
    expect(sentMeals()).toHaveLength(0);
    await does(() => client.clear());
    await open({ user: 'user-a' });
    await pass(2000);
    expect(sentMeals()).toMatchObject([{ user: 'user-a' }]);
    expect(stored()).toEqual({});
  });
  it('is sent by nobody while the account is being erased', async () => {
    await ask();
    server.offline = true;
    await does(() => meals.ate(), 5000);
    server.offline = false;
    const goOn = answersNow.hold();
    await pass(700_000);
    expect(sentMeals()).toHaveLength(0);
    await does(goOn, 1000);
    expect(server.account().journal).toHaveLength(1);
  });
  it('is not taken for a lunch on a later day, and nothing is written', async () => {
    jest.setSystemTime(new Date(2026, 0, 6, 0, 5));
    server.past('2026-01-06#lunch', 'near');
    await open();
    await does(() => meals.open('2026-01-06#lunch'), 1000);
    jest.setSystemTime(new Date(2026, 0, 5, 23, 0));
    await open();
    await does(() => meals.ate(), 1000);
    expect(stored()).toEqual({});
    expect(sentMeals()).toHaveLength(0);
  });
  it('stays on the question, and says so, when the phone cannot write it down', async () => {
    await ask();
    storage.setItem = async () => Promise.reject(new Error('Full'));
    await does(() => meals.ate(), 1000);
    expect(meals.step).toBe('ate');
    expect(alerts).toHaveBeenCalledWith('Could not save', expect.any(String));
    expect(sentMeals()).toHaveLength(0);
  });
  it('holds no position, distance or email address', async () => {
    await open();
    await does(() => today.go(), 6000);
    server.offline = true;
    await does(() => meals.open(KEY), 1000);
    await does(() => meals.ate(), 5000);
    expect(storage.data[ANSWERS_KEY]).toContain('near House');
    expect(storage.data[ANSWERS_KEY]).not.toMatch(/37\.5|122\.3|"km"|latitude|longitude|token|@/);
  });
});

describe('settings', () => {
  it('changes one thing and keeps the rest', async () => {
    server.account().onboarding = { state: 'complete', limits: ['pork'], loved: [10] };
    server.account().meals = [lunchPlan({ local_window_start: '13:00' })];
    await open();
    expect(settings).toMatchObject({ foodLimits: ['pork'], priceLimitCents: 2500, lunchMinute: 780 });
    expect(today).toMatchObject({ minute: 780, seeds: [10] });
    await does(() => settings.saveFoodLimits(['beef']));
    await does(() => settings.saveLoved([12, 10]));
    await does(() => settings.savePrice(null));
    expect(server.account().onboarding).toEqual({ state: 'complete', limits: ['beef'], loved: [12, 10] });
    expect(server.account().meals).toMatchObject([{ local_window_start: '13:00', price_limit_cents: null }]);
    expect(settings).toMatchObject({ foodLimits: ['beef'], priceLimitCents: null });
  });
  it('takes out one pin, by what the server has now', async () => {
    server.account().onboarding = { state: 'complete', limits: ['pork'], loved: [10, 12] };
    await open();
    server.account().onboarding.loved.push(13); // on another phone
    await does(() => settings.removeLoved(12));
    expect(server.account().onboarding).toMatchObject({ limits: ['pork'], loved: [10, 13] });
    expect(today.seeds).toEqual([10, 13]);
  });
  it('loses none of two changes made at once, and one that failed does not stop the next', async () => {
    server.account().onboarding = { state: 'complete', limits: [], loved: [10, 12] };
    server.delay = 100;
    await open();
    await pass(1000);
    await does(() => {
      settings.saveTime(780);
      settings.savePrice(4000);
      settings.removeLoved(12);
      settings.saveFoodLimits(['beef']);
    }, 5000);
    expect(server.account().meals).toMatchObject([{ local_window_start: '13:00', price_limit_cents: 4000 }]);
    expect(server.account().onboarding).toMatchObject({ limits: ['beef'], loved: [10] });
    server.faults = [{ path: /onboarding/, method: 'PUT', how: { status: 422, body: { code: 'validation_error', message: 'x' } } }];
    let refused = 0;
    await does(() => {
      settings.saveLoved([99]).catch(() => (refused += 1));
      settings.saveLoved([11]);
    }, 3000);
    expect(refused).toBe(1);
    expect(server.account().onboarding.loved).toEqual([11]);
  });
});
