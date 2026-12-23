/**
 * Lunch ranking, ported from prototypes/lunch-pick/index.html.  Uses the
 * invented fixture only.
 */

import { pilotFixture as data } from '../__fixtures__/pilotFixture';
import { eventIds, memoryStorage, EventStore, sessionFor, tasteInputs, type PickSnapshot } from '../events';
import { candidateKey, openUntil, rankLunch, type RankInput } from '../rank';

const base: RankInput = { day: 'mon', minute: 690, liked: [], tried: [], skip: [], penalties: {} };
const order = (input: Partial<RankInput>) =>
  rankLunch(data, { ...base, ...input }).candidates.map((c) => candidateKey(c.dishId, c.restaurant.name));

describe('open-hours filter', () => {
  it('needs the restaurant open at least 30 minutes after the lunch time', () => {
    const beta = data.restaurants[1];
    expect(openUntil(beta, 'mon', 690)).toBe(720); // 11:30, closes 12:00
    expect(openUntil(beta, 'mon', 705)).toBeNull(); // 11:45 + 30 > 12:00
    expect(openUntil(beta, 'tue', 690)).toBeNull(); // no hours that day
  });

  it('drops closed restaurants and counts what is open', () => {
    const at1130 = rankLunch(data, base);
    expect(at1130.openCount).toBe(3);
    const at1145 = rankLunch(data, { ...base, minute: 705 });
    expect(at1145.openCount).toBe(2);
    expect(at1145.candidates.some((c) => c.restaurant.name === 'Beta Cafe')).toBe(false);
    const tuesday = rankLunch(data, { ...base, day: 'tue' });
    expect(tuesday.openCount).toBe(0);
    expect(tuesday.candidates).toEqual([]);
  });

  it('keeps only lunch mains (no desserts, dinner-only or breakfast-only dishes)', () => {
    const ids = new Set(rankLunch(data, base).candidates.map((c) => c.dishId));
    expect([...ids].sort()).toEqual([10, 11, 12, 13, 16]);
    expect(rankLunch(data, base).dishCount).toBe(5);
  });
});

describe('scoring', () => {
  it('falls back to familiar dishes when nothing is liked yet', () => {
    const r = rankLunch(data, base);
    expect(r.candidates[0].dishId).toBe(10); // fam 1 → 0.45
    expect(r.candidates[0].score).toBeCloseTo(0.45);
    expect(r.candidates[0].why).toMatch(/Popular nearby/);
  });

  it('scores by best similarity to a liked dish, with a fixed score for the liked dish itself', () => {
    const r = rankLunch(data, { ...base, liked: [10] });
    expect(r.candidates.map((c) => candidateKey(c.dishId, c.restaurant.name))).toEqual([
      '11@Alpha Kitchen',
      '10@Alpha Kitchen',
      '12@Beta Cafe',
      '16@Gamma Grill',
      '13@Beta Cafe', // 0 similarity; ties break by dish ID, then restaurant name
      '13@Gamma Grill',
    ]);
    expect(r.candidates[0].why).toBe('Eats like Alpha Noodle Soup: both built on broth, noodles.');
    expect(r.candidates[0].isNew).toBe(true);
    expect(r.candidates[1].why).toBe('One you already enjoy.');
    expect(r.candidates[1].score).toBeCloseTo(0.42);
    expect(r.candidates[1].isNew).toBe(false);
    expect(r.candidates[4].why).toBe('Something new for you.');
  });

  it('counts a dish already eaten for less', () => {
    const r = rankLunch(data, { ...base, liked: [10], tried: [11] });
    expect(r.candidates[0].dishId).toBe(10);
    const eleven = r.candidates.find((c) => c.dishId === 11)!;
    expect(eleven.score).toBeCloseTo(0.35);
    expect(eleven.isNew).toBe(false);
  });

  it('is deterministic', () => {
    expect(order({ liked: [10, 13] })).toEqual(order({ liked: [10, 13] }));
  });
});

it('never offers a dish that is only on a dinner or breakfast menu there', () => {
  const input: RankInput = { day: 'mon', minute: 735, liked: [], tried: [], skip: [], penalties: {} };
  const [alpha, ...others] = data.restaurants;
  const dinnerOnly = { ...alpha, offers: alpha.offers.map((o) => (o.d === 10 ? { ...o, lunch: false } : o)) };
  const ids = (restaurants: typeof data.restaurants) =>
    rankLunch({ ...data, restaurants }, input).candidates.map((c) => c.dishId);
  expect(ids(data.restaurants)).toContain(10);
  expect(ids([dinnerOnly, ...others])).not.toContain(10);
  expect(ids([dinnerOnly, ...others])).toContain(11);
});

describe('Another', () => {
  it('passes on the dish at that restaurant and makes the restaurant less likely', () => {
    const first = order({ liked: [10] });
    expect(first[0]).toBe('11@Alpha Kitchen');
    const afterOne = order({ liked: [10], skip: ['11@Alpha Kitchen'], penalties: { 'Alpha Kitchen': 1 } });
    expect(afterOne).not.toContain('11@Alpha Kitchen');
    expect(afterOne[0]).toBe('10@Alpha Kitchen'); // 0.42 × 0.8 = 0.336 still beats 0.3
    const afterTwo = order({
      liked: [10],
      skip: ['11@Alpha Kitchen', '10@Alpha Kitchen'],
      penalties: { 'Alpha Kitchen': 2 },
    });
    expect(afterTwo[0]).toBe('12@Beta Cafe');
  });

  it('derives skips and penalties from appended Another events', async () => {
    const store = new EventStore(memoryStorage());
    const wk = '2026-12-14#lunch';
    await store.append({ id: eventIds.another(wk, 0, 11, 'Alpha Kitchen'), type: 'response', windowKey: wk,
      action: 'another', dishId: 11, restaurant: 'Alpha Kitchen' });
    const s = sessionFor(await store.load(), wk);
    expect(s.skip).toEqual(['11@Alpha Kitchen']);
    expect(s.penalties).toEqual({ 'Alpha Kitchen': 1 });
    expect(order({ liked: [10], skip: s.skip, penalties: s.penalties })[0]).toBe('10@Alpha Kitchen');
  });
});

describe('Go is final for the meal window', () => {
  const wk = '2026-12-14#lunch';
  const pick: PickSnapshot = {
    dishId: 11, dishName: 'Beta Broth Noodles', restaurant: 'Alpha Kitchen', address: '1 Example St',
    website: null, price: '15.50', why: 'x', isNew: true, minute: 690,
  };

  it('keeps the Go pick; later Another / Not today / a second Go change nothing', async () => {
    const store = new EventStore(memoryStorage());
    await store.append({ id: eventIds.go(wk), type: 'response', windowKey: wk, action: 'go', dishId: 11,
      restaurant: 'Alpha Kitchen', pick });
    await store.append({ id: eventIds.another(wk, 0, 11, 'Alpha Kitchen'), type: 'response', windowKey: wk,
      action: 'another', dishId: 11, restaurant: 'Alpha Kitchen' });
    await store.append({ id: eventIds.toggle(wk, 'not_today', 0), type: 'response', windowKey: wk,
      action: 'not_today', dishId: null, restaurant: null });
    const second = await store.append({ id: eventIds.go(wk), type: 'response', windowKey: wk, action: 'go',
      dishId: 10, restaurant: 'Alpha Kitchen', pick: { ...pick, dishId: 10, dishName: 'Alpha Noodle Soup' } });
    expect(second.added).toBe(false);
    const s = sessionFor(await store.load(), wk);
    expect(s.state).toBe('go');
    expect(s.go?.dishId).toBe(11);
    expect(s.skip).toEqual([]);
    // Another meal window is unaffected.
    expect(sessionFor(await store.load(), '2026-12-15#lunch').state).toBe('pick');
  });

  it('Not today can be undone before Go', async () => {
    const store = new EventStore(memoryStorage());
    await store.append({ id: eventIds.toggle(wk, 'not_today', 0), type: 'response', windowKey: wk,
      action: 'not_today', dishId: null, restaurant: null });
    expect(sessionFor(await store.load(), wk).state).toBe('skipped');
    await store.append({ id: eventIds.toggle(wk, 'undo_not_today', 1), type: 'response', windowKey: wk,
      action: 'undo_not_today', dishId: null, restaurant: null });
    expect(sessionFor(await store.load(), wk).state).toBe('pick');
  });
});

describe('history affects the ranking', () => {
  it('enjoyed dishes join the taste seeds and eaten dishes count less', async () => {
    const store = new EventStore(memoryStorage());
    const wk = '2026-12-10#lunch';
    await store.confirmMeal(
      { windowKey: wk, outcome: 'ate_pick', dishId: 13, dishName: 'Delta Taco Plate', restaurant: 'Beta Cafe',
        pickDishId: 13, pickWasFirst: true },
      [10],
    );
    await store.append({ id: eventIds.enjoy(wk), type: 'enjoy', windowKey: wk, enjoyed: true });
    const taste = tasteInputs([10], await store.load());
    expect(taste).toEqual({ liked: [10, 13], tried: [13] });

    const before = rankLunch(data, { ...base, liked: [10] });
    const after = rankLunch(data, { ...base, ...taste });
    expect(before.candidates[0].dishId).toBe(11);
    expect(after.candidates[0].dishId).toBe(16);
    expect(after.candidates[0].why).toBe('Eats like Delta Taco Plate: both built on flatbread, salsa.');
    const taco = after.candidates.find((c) => c.dishId === 13)!;
    expect(taco.score).toBeCloseTo(0.42 * 0.7);
  });

  it('a dish eaten but not enjoyed is only marked as tried', async () => {
    const store = new EventStore(memoryStorage());
    const wk = '2026-12-10#lunch';
    await store.confirmMeal(
      { windowKey: wk, outcome: 'ate_pick', dishId: 11, dishName: 'Beta Broth Noodles', restaurant: 'Alpha Kitchen',
        pickDishId: 11, pickWasFirst: true },
      [10],
    );
    await store.append({ id: eventIds.enjoy(wk), type: 'enjoy', windowKey: wk, enjoyed: false });
    expect(tasteInputs([10], await store.load())).toEqual({ liked: [10], tried: [11] });
  });
});
