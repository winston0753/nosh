/** The parts without a screen: choosing, the shapes for the screens, the saved lunch, moving in, reminders. */

import { NoshClient } from '../../api/client';
import { pilotFixture } from '../../personal/__fixtures__/pilotFixture';
import { journal, memoryStorage, type NoshEvent } from '../../personal/events';
import { GENERIC_REMINDER, planReminders } from '../../personal/reminder';
import { DEFAULT_SETTINGS } from '../../personal/settings';
import type { PilotData } from '../../personal/types';
import { AREA, DISHES, FakeServer, HERE, lunchPlan, NEXT_AREA, north } from '../__fixtures__/fakeServer';
import { ANSWERS_KEY, loadAnswers, sameAnswer } from '../answers';
import { checkDishName, ServerError } from '../api';
import { clearServerCache, loadDay, saveDay, TODAY_KEY, type ServerDay } from '../cache';
import { chooseOption } from '../choose';
import { blockedText } from '../day';
import { MAX_LOVED, moveIn, MOVED_KEY, planMoveIn, saveLunchTime, savePriceLimit, withLunch, type MoveInInput } from '../moveInSteps';
import { historyEvents } from '../queries';
import { pickText, reminderCame, serverReminders } from '../reminderText';
import {
  bundledRestaurant, clockMinute, clockText, goFrom, limitText, NO_DISH, priceText, toCandidate, toSnapshot, whyText, withDishes,
} from '../toCandidate';
import type { DishCard, PickOption, ServerMeal, ServerProposal } from '../types';

const KEY = '2026-01-05#lunch'; // a Monday

const option = (id: string, score: number, far: number | null, more: Partial<PickOption> = {}): PickOption => ({
  offering_id: id, place_id: `place-${id}`, place_name: id, area: AREA, dish_id: 10, dish_name: 'x', pick_kind: 'broader', score,
  place_point: far === null ? null : north(far), ...more,
});
const chosen = (options: PickOption[], position: typeof HERE | null = HERE) => chooseOption(options, AREA, position)?.option.offering_id ?? null;

describe('choosing by distance (D070)', () => {
  it('leaves the pick to the server without a position or options', () => {
    expect(chosen([option('a', 1, 0.1)], null)).toBeNull();
    expect(chosen([])).toBeNull();
  });
  it('halves a long walk, and leaves a short one alone', () => {
    expect(chosen([option('far', 1, 2.5), option('near', 0.6, 0.2)])).toBe('near');
    expect(chosen([option('far', 1, 2.5), option('near', 0.4, 0.2)])).toBe('far');
    expect(chosen([option('ten', 0.9, 0.5), option('two', 0.89, 0.1)])).toBe('ten');
  });
  it('puts a place without a point in between', () => {
    expect(chosen([option('unknown', 1, null), option('near', 0.81, 0.1)])).toBe('near');
    expect(chosen([option('unknown', 1, null), option('near', 0.79, 0.1)])).toBe('unknown');
  });
  it('takes another area only up close and with an exact point', () => {
    const other = { area: NEXT_AREA };
    expect(chosen([option('across', 1, 2.1, other)])).toBeNull();
    expect(chosen([option('across', 1, null, other)])).toBeNull();
    expect(chosen([option('across', 1, 0.4, other), option('here', 0.9, 0.4)])).toBe('across');
  });
  it('settles a tie by distance, then always the same way', () => {
    expect(chosen([option('b', 1, 0.3), option('a', 1, 0.2)])).toBe('a');
    const same = [option('b', 1, 0.2, { dish_id: 12 }), option('a', 1, 0.2, { dish_id: 11 })];
    expect([chosen(same), chosen([...same].reverse())]).toEqual(['a', 'a']);
  });
});

const card = (more: Partial<DishCard> = {}): DishCard => ({
  id: 11, name: 'Beta Broth Noodles', home_country: 'Vietnam', region: 'x', description: 'From the server.', menu_names: ['Noodles no. 4'],
  price_cents: 1550, open_until: '14:00', pick_kind: 'adjacent', is_new: true, like_dish: null, shared_ingredients: [], ...more,
});
const proposal = (dish: DishCard | null = card(), more: Partial<ServerProposal> = {}): ServerProposal => ({
  id: 'p1', place_id: 'place', place_name: 'Alpha Kitchen', kind_of_proposal: 'dish', dish, address: '1 Example St, San Mateo', sequence_number: 1, ...more,
});
const context = { data: pilotFixture, area: AREA, day: 'mon', minute: 735 } as const;

describe('a pick as the screens know it', () => {
  it('writes prices and times like the bundled data', () => {
    expect([1800, 1550, 1505, null].map(priceText)).toEqual(['18', '15.50', '15.05', null]);
    expect([limitText(2500), limitText(null)]).toEqual(['$25', 'Any price']);
    expect([clockMinute('15:00'), clockMinute(null), clockMinute('late'), clockText(735)]).toEqual([900, null, null, '12:15']);
  });
  it('gives the reason in the words of the phone', () => {
    const like = { id: 10, name: 'Alpha Noodle Soup' };
    expect(whyText(card({ like_dish: like, shared_ingredients: ['broth', 'noodles'] }))).toBe('Eats like Alpha Noodle Soup: both built on broth, noodles.');
    expect(whyText(card({ like_dish: like }))).toBe('Eats like Alpha Noodle Soup.');
    expect(whyText(card({ pick_kind: 'familiar', is_new: false }))).toBe('One you already enjoy.');
    expect(whyText(card({ pick_kind: 'well_known' }))).toMatch(/^Popular nearby/);
    expect(whyText(card())).toBe('Something new for you.');
    expect(whyText(card({ is_new: false }))).toBe('One you have had before.');
  });
  it('adds the website, point and hours of the same branch, and nothing the server denies', () => {
    const c = toCandidate(proposal(), context);
    expect(c).toMatchObject({
      proposalId: 'p1', dishId: 11, openUntil: 840, isNew: true, dish: { desc: 'From the server.', fam: 2 },
      offer: { names: ['Noodles no. 4'], price: '15.50' }, restaurant: { website: 'https://alpha.example/', hours: { mon: [[660, 840]] } },
    });
    expect(c).not.toHaveProperty('km');
    expect(toCandidate(proposal(card({ open_until: '13:00' })), context)).toMatchObject({ openUntil: 780, restaurant: { hours: {} } });
    expect(toCandidate(proposal(card(), { address: '9 Other St' }), context)).toMatchObject({ restaurant: { website: null, address: '9 Other St' } });
  });
  it('knows no closing time, a time after midnight, and a restaurant proposal', () => {
    expect(toCandidate(proposal(card({ open_until: null })), context)?.openUntil).toBe(0);
    expect(toCandidate(proposal(card({ open_until: '01:00' })), context)?.openUntil).toBe(1500);
    expect(toCandidate(proposal(null), context)).toBeNull();
  });
  it('never saves the distance', () => {
    const c = toCandidate(proposal(), { ...context, point: north(0.5), position: HERE });
    expect(c?.km).toBeCloseTo(0.5, 1);
    if (c) expect(Object.keys(toSnapshot(c, 735, 'San Mateo'))).not.toContain('km');
  });
  it('knows a branch by its street, or by its name when that is there once', () => {
    const chain: PilotData = { ...pilotFixture, restaurants: ['1 A St', '2 B St'].map((address) => ({ ...pilotFixture.restaurants[0], address })) };
    expect(bundledRestaurant(chain, 'alpha kitchen', '2 B St., Town')?.address).toBe('2 B St');
    expect(bundledRestaurant(chain, 'Alpha Kitchen', null)).toBeNull();
    expect(bundledRestaurant(pilotFixture, 'Alpha Kitchen', null)?.address).toBe('1 Example St');
  });
  it('adds only the dishes that the bundled data lacks', () => {
    expect(withDishes(pilotFixture, [DISHES[10]])).toBe(pilotFixture);
    const more = withDishes(pilotFixture, [DISHES[10], DISHES[90]]);
    expect(more.dishes[90]).toMatchObject({ name: 'Iota Dumplings', country: 'China' });
    expect(more.dishes[10]).toBe(pilotFixture.dishes[10]);
  });
});

const meal = (more: Partial<ServerMeal> = {}): ServerMeal => ({
  id: 'm1', proposal_id: 'p1', session_id: 's1', meal_window_key: KEY, place_id: 'x', place_name: 'Alpha Kitchen', outcome: 'ate_pick', dish: DISHES[90],
  dish_name: 'Iota Dumplings', enjoyment_answered: true, enjoyed: true, is_new: true, is_first_pick: true, corrected: false,
  confirmed_at: '2026-01-05T20:00:00Z', ...more,
});

it('makes a meal a journal entry, also with the user’s own words, and none for a lunch that was missed', () => {
  const entries = (m: ServerMeal) => journal(historyEvents([m], undefined, [], pilotFixture, 735));
  expect(entries(meal())).toEqual([{
    windowKey: KEY, at: '2026-01-05T20:00:00Z', dishId: 90, dishName: 'Iota Dumplings', restaurant: 'Alpha Kitchen', outcome: 'ate_pick', isNew: true, enjoyed: true,
  }]);
  expect(entries(meal({ outcome: 'ate_other', dish: null, dish_name: 'Soup' }))).toMatchObject([{ dishId: null, dishName: 'Soup' }]);
  expect(entries(meal({ outcome: 'didnt_go', dish: null, dish_name: null }))).toEqual([]);
  expect(goFrom(meal({ dish: null, dish_name: null }), pilotFixture, 735, false)).toMatchObject({ dishId: NO_DISH, address: '1 Example St' });
});

it('says what got in the way', () => {
  expect(blockedText(['price'])).toBe('What got in the way: your price limit.');
  expect(blockedText(['food_limits', 'price', 'hours', 'holiday'])).toBe('What got in the way: what you don’t eat, your price limit and opening hours.');
  expect(blockedText([])).toBe('Nosh found no dish for this lunch.');
});

describe('the lunch kept on the phone', () => {
  const day = {
    windowKey: KEY, area: AREA, session: { id: 's' }, options: [option('a', 1, 0.2)], pickArea: null, passed: [], go: null, sent: null, handoffs: [],
    replaced: false, ahead: false, seen: null,
  } as unknown as ServerDay;

  it('is for one account and one lunch, without the options', async () => {
    const storage = memoryStorage();
    await saveDay(storage, 'a', day);
    expect(await loadDay(storage, 'a', KEY)).toEqual({ ...day, options: [] });
    expect(await loadDay(storage, 'b', KEY)).toBeNull();
    expect(await loadDay(storage, 'a', '2026-01-06#lunch')).toBeNull();
    expect(await loadDay(memoryStorage({ [TODAY_KEY]: '{oops' }), 'a', KEY)).toBeNull();
  });
  it('does not come back when a write was under way at sign-out', async () => {
    const storage = memoryStorage();
    await Promise.all([saveDay(storage, 'a', day), clearServerCache(storage)]);
    expect(await storage.getItem(TODAY_KEY)).toBeNull();
  });
});

const ate = (dishId: number, enjoyed: boolean): NoshEvent[] => {
  const windowKey = `2025-12-${dishId}#lunch`;
  const base = { at: `2025-12-${dishId}T20:00:00Z`, windowKey };
  return [
    { ...base, id: `${dishId}c`, type: 'confirm', outcome: 'ate_pick', dishId, dishName: `Dish ${dishId}`, restaurant: 'R', isNew: true, firstPick: true },
    { ...base, id: `${dishId}e`, type: 'enjoy', enjoyed },
  ];
};

describe('answers kept on the phone (D078)', () => {
  const meal = (more: Partial<ServerMeal>) => ({ outcome: 'ate_other', dish: null, dish_name: null, ...more }) as ServerMeal;
  it('knows whether the server’s meal is the one the user meant', () => {
    expect(sameAnswer({ outcome: 'ate_pick' }, meal({ outcome: 'ate_pick', dish: DISHES[11] }))).toBe(true);
    expect(sameAnswer({ outcome: 'ate_pick' }, meal({ dish: DISHES[12] }))).toBe(false);
    expect(sameAnswer({ outcome: 'ate_other', dish_id: 12 }, meal({ dish: DISHES[12] }))).toBe(true);
    expect(sameAnswer({ outcome: 'ate_other', dish_id: 12 }, meal({ outcome: 'didnt_go' }))).toBe(false);
    expect(sameAnswer({ outcome: 'ate_other', dish_name: 'Mum’s  soup' }, meal({ dish_name: "mum's soup" }))).toBe(true);
    expect(sameAnswer({ outcome: 'ate_other', dish_name: 'kappa stew' }, meal({ dish: DISHES[91], dish_name: 'Kappa Stew' }))).toBe(true);
    expect(sameAnswer({ outcome: 'ate_other', dish_name: 'beta broth noodles' }, meal({ outcome: 'ate_pick', dish: DISHES[11], dish_name: 'Beta Broth Noodles' }))).toBe(true);
    // Another name of that dish, or another phone's answer: the phone cannot tell.
    expect(sameAnswer({ outcome: 'ate_other', dish_name: 'stew' }, meal({ dish: DISHES[91], dish_name: 'Kappa Stew' }))).toBe(false);
    expect(sameAnswer({ outcome: 'ate_other', dish_name: 'stew' }, meal({ outcome: 'ate_pick', dish: DISHES[11], dish_name: 'Beta Broth Noodles' }))).toBe(false);
  });
  it('reads nothing from a broken store, and takes only what it can send', async () => {
    const storage = memoryStorage({ [ANSWERS_KEY]: '{oops' });
    expect(await loadAnswers(storage, 'a')).toEqual([]);
    storage.data[ANSWERS_KEY] = JSON.stringify({ a: [null, {}, { windowKey: 'w', proposalId: 'p', go: {} }], b: 'x' });
    expect(await loadAnswers(storage, 'a')).toEqual([]);
    expect(await loadAnswers(storage, 'b')).toEqual([]);
  });
  it('leaves out an entry with a part missing, and keeps the good one next to it', async () => {
    const go = { dishId: 11, dishName: 'Soup', restaurant: 'R', minute: 735 };
    const good = { windowKey: KEY, proposalId: 'p', at: '2026-01-05T20:00:00Z', go, answer: { outcome: 'ate_pick' }, dish: null, meal: null, enjoyment: null };
    const broken = [
      { ...good, at: undefined }, { ...good, go: { ...go, dishName: undefined } }, { ...good, go: { ...go, restaurant: 3 } }, { ...good, go: { ...go, dishId: '11' } }, { ...good, go: { ...go, minute: undefined } },
      { ...good, answer: {} }, { ...good, answer: { outcome: 'ate_it_all' } }, { ...good, answer: { outcome: 'ate_other' } }, { ...good, answer: null },
      { ...good, answer: null, enjoyment: { enjoyed: true }, meal: {} }, { ...good, dish: {} }, { ...good, enjoyment: {} },
    ];
    const kept = await loadAnswers(memoryStorage({ [ANSWERS_KEY]: JSON.stringify({ a: [...broken, good] }) }), 'a');
    expect(kept).toEqual([good]);
    expect(journal(historyEvents([], undefined, [], pilotFixture, 735, { list: kept, late: true }))).toHaveLength(1);
  });
  it.each([
    ['x'.repeat(120), null],
    ['🍜'.repeat(120), null],
    ['Mum’s  soup', null],
    ['x'.repeat(121), 'long_name'],
    ['soup\u0007', 'unreadable_name'],
    ['soup\nof the day', 'unreadable_name'],
    ['soup \ud83c', 'unreadable_name'],
    ['\u200b\u200d', 'unreadable_name'],
  ])('knows which typed names the server refuses (%#)', (name, code) => {
    let found: string | null = null;
    try {
      checkDishName(name);
    } catch (e) {
      found = (e as ServerError).code;
    }
    expect(found).toBe(code);
  });
});

describe('moving in', () => {
  const input = (more: Partial<MoveInInput> = {}): MoveInInput => ({
    settings: { ...DEFAULT_SETTINGS, seeds: [13, 10] }, events: [...ate(11, true), ...ate(12, false)], timeZone: 'America/Los_Angeles', ...more,
  });
  let server: FakeServer;
  beforeEach(() => {
    server = new FakeServer();
    server.install();
    server.account().onboarding = { state: 'pending', limits: [], loved: [] };
    server.account().meals = [];
  });

  it('takes pins first, then enjoyed dishes, and no more than the server does', () => {
    expect(planMoveIn(input())).toMatchObject({
      onboarding: { food_limits: [], loved_dish_ids: [13, 10, 11], completed: true },
      lunch: { local_window_start: '12:15', local_window_end: '15:00', price_limit_cents: 2500, notifications_enabled: false },
    });
    const seeds = Array.from({ length: 70 }, (_, i) => i + 100);
    expect(planMoveIn(input({ settings: { ...DEFAULT_SETTINGS, seeds } })).onboarding.loved_dish_ids).toEqual(seeds.slice(0, MAX_LOVED));
  });
  it('puts lunch after the nudge, unless that is off or at an odd time', () => {
    const start = (hour: number, minute: number, enabled = true) =>
      planMoveIn(input({ settings: { ...DEFAULT_SETTINGS, reminder: { enabled, hour, minute } } })).lunch.local_window_start;
    expect([start(11, 30), start(13, 0), start(13, 0, false), start(8, 0), start(20, 0)]).toEqual(['11:45', '13:15', '12:15', '12:15', '12:15']);
  });
  it('carries the two new answers, any price included', () => {
    const p = planMoveIn(input({ foodLimits: ['pork'], priceLimitCents: null }));
    expect([p.onboarding.food_limits, p.lunch.price_limit_cents]).toEqual([['pork'], null]);
  });
  it('sends everything once for each account, and leaves the phone’s own journal alone', async () => {
    const storage = memoryStorage({ 'nosh.personal.events.v1': 'mine' });
    const plan = planMoveIn(input());
    expect(await moveIn(server.api(), 'user-a', plan, storage)).toBe('moved');
    expect(server.account().onboarding).toEqual({ state: 'complete', limits: [], loved: [13, 10, 11] });
    expect(server.account().meals).toMatchObject([{ meal_type: 'lunch', time_zone: 'America/Los_Angeles' }]);
    const calls = server.calls.length;
    expect(await moveIn(server.api(), 'user-a', plan, storage)).toBe('already');
    expect(server.calls).toHaveLength(calls);
    expect(await storage.getItem('nosh.personal.events.v1')).toBe('mine');
    expect(JSON.stringify(server.calls)).not.toContain('Dish 12');
    // The next account on this phone.
    server.account('user-b').onboarding.state = 'pending';
    expect(await moveIn(server.api('user-b'), 'user-b', plan, storage)).toBe('moved');
    expect(await moveIn(server.api(), 'user-a', plan, storage)).toBe('already');
  });
  it('sends nothing by itself after the data was deleted, and starts again when asked to', async () => {
    const storage = memoryStorage();
    await moveIn(server.api(), 'user-a', planMoveIn(input()), storage);
    await new NoshClient('user-a').deleteMyProductData();
    expect(await moveIn(server.api(), 'user-a', planMoveIn(input()), storage)).toBe('already');
    expect(server.account()).toMatchObject({ onboarding: { state: 'pending' }, meals: [] });
    const answers = planMoveIn(input({ settings: { ...DEFAULT_SETTINGS, seeds: [12] }, events: [], priceLimitCents: 3000 }));
    expect(await moveIn(server.api(), 'user-a', answers, storage, true)).toBe('moved');
    expect(server.account()).toMatchObject({ onboarding: { state: 'complete', loved: [12] }, meals: [{ price_limit_cents: 3000 }] });
    expect(await moveIn(server.api(), 'user-a', planMoveIn(input()), storage, true)).toBe('finished');
    expect(await storage.getItem(MOVED_KEY)).toBe('["user-a"]');
  });
  it('never changes an account that finished elsewhere', async () => {
    server.account().onboarding = { state: 'complete', limits: ['beef'], loved: [90] };
    const storage = memoryStorage();
    expect(await moveIn(server.api(), 'user-a', planMoveIn(input()), storage)).toBe('finished');
    expect(server.sent('PUT', /./)).toHaveLength(0);
    expect(await storage.getItem(MOVED_KEY)).toContain('user-a');
  });
  it('starts over after a failure in the middle', async () => {
    const storage = memoryStorage();
    server.faults = [{ path: /onboarding/, method: 'PUT', how: { status: 500, body: {} } }];
    await expect(moveIn(server.api(), 'user-a', planMoveIn(input()), storage)).rejects.toThrow();
    expect(server.account().onboarding.state).toBe('pending');
    expect(await storage.getItem(MOVED_KEY)).toBeNull();
    expect(await moveIn(server.api(), 'user-a', planMoveIn(input()), storage)).toBe('moved');
    expect(server.account().meals).toHaveLength(1);
  });
  it('drops pins the server’s catalog lacks, and no other refusal', async () => {
    const plan = planMoveIn(input({ settings: { ...DEFAULT_SETTINGS, seeds: [500, 13, 400] } }));
    expect(await moveIn(server.api(), 'user-a', plan, memoryStorage())).toBe('moved');
    expect(server.account().onboarding.loved).toEqual([13, 11]);
    server.account('user-b').onboarding.state = 'pending';
    server.faults = [{ path: /onboarding/, method: 'PUT', how: { status: 422, body: { code: 'validation_error', message: 'Other' } } }];
    await expect(moveIn(server.api('user-b'), 'user-b', plan, memoryStorage())).rejects.toThrow('Other');
  });
  it('keeps another meal, and changes only the price', async () => {
    const dinner = lunchPlan({ meal_type: 'dinner', price_limit_cents: 4000 });
    expect(withLunch({ meals: [lunchPlan(), dinner] }, planMoveIn(input()).lunch, 'UTC').meals.map((m) => [m.meal_type, m.price_limit_cents])).toEqual([
      ['lunch', 2500],
      ['dinner', 4000],
    ]);
    await expect(savePriceLimit(server.api(), 1500)).rejects.toBeInstanceOf(ServerError);
    server.account().meals = [lunchPlan({ local_window_start: '13:00' }), dinner];
    await savePriceLimit(server.api(), null);
    expect(server.account().meals).toMatchObject([{ local_window_start: '13:00', price_limit_cents: null }, { price_limit_cents: 4000 }]);
  });
  it('moves lunch to another time and leaves its price', async () => {
    server.account().meals = [lunchPlan({ price_limit_cents: 3000 })];
    await saveLunchTime(server.api(), 795);
    expect(server.account().meals).toMatchObject([{ local_window_start: '13:15', local_window_end: '15:00', price_limit_cents: 3000 }]);
  });
});

describe('reminders', () => {
  const now = new Date(2026, 0, 5, 9, 0); // Monday morning
  const reminder = { enabled: true, hour: 11, minute: 45 };
  const pick = toCandidate(proposal(), context);
  const plan = (open: Parameters<typeof serverReminders>[0]['open'], events: NoshEvent[] = []) => serverReminders({ reminder, now, events, open });

  it('names the pick of the open lunch only', () => {
    const [today, ...later] = plan({ windowKey: KEY, pick, nothing: false });
    expect(today).toMatchObject({ windowKey: KEY, title: 'Feeling Vietnamese today?', body: expect.stringContaining('Beta Broth Noodles at Alpha Kitchen, open till 2') });
    expect(later).toHaveLength(4);
    later.forEach((r) => expect(r).toMatchObject(GENERIC_REMINDER));
  });
  it('keeps the days and ids of the phone’s own plan', () => {
    const own = planReminders({ reminder, now, data: null, seeds: [], events: [] });
    expect(plan(null)).toEqual(own);
  });
  it('has come at its time on a weekday, and never at a weekend or when it is off', () => {
    const came = (key: string, day: number, hour: number, on = true) => reminderCame(key, { ...reminder, enabled: on }, new Date(2026, 0, day, hour, 45));
    expect([came(KEY, 5, 10), came(KEY, 5, 11), came(KEY, 5, 11, false), came('2026-01-04#lunch', 4, 12)]).toEqual([false, true, false, false]);
  });
  it('claims no closing time that is not known', () => {
    const c = toCandidate(proposal(card({ open_until: null })), context);
    expect(c && pickText(c).body).toBe('Beta Broth Noodles at Alpha Kitchen. Open Nosh and slide to go.');
  });
  it('is quiet about a lunch that is answered or has nothing, and when it is off', () => {
    expect(plan({ windowKey: KEY, pick: null, nothing: true }).map((r) => r.windowKey)).not.toContain(KEY);
    const skipped: NoshEvent = { id: 'x', at: now.toISOString(), windowKey: KEY, type: 'response', action: 'not_today', dishId: null, restaurant: null };
    expect(plan(null, [skipped]).map((r) => r.windowKey)).not.toContain(KEY);
    expect(serverReminders({ reminder: { ...reminder, enabled: false }, now, events: [], open: null })).toEqual([]);
  });
});
