/**
 * What nothing may override (D063, D064): food limits, the price limit and opening hours. Most of it goes through the
 * API for many lunches, and compares every pick in the database with the facts of its dish and restaurant.
 */

import { at } from '../../support/clock';
import { DISH, pickInFront, tab } from '../../support/app';
import { AREA, ask, begin, BREAKS, factsOf, makeAccount, openAs, openYou, passOnEverything, picksOf, type Session } from '../../support/serverMode';
import { expect, test } from '../../support/test';

/** Two weeks before the change to summer time, weekends included. */
const DAYS = Array.from({ length: 12 }, (_, i) => `2027-03-${String(i + 1).padStart(2, '0')}`);
const AREAS = [AREA, 'burlingame-millbrae', 'san-mateo'];
const LOVES = [DISH.padThai, DISH.tonkotsu, DISH.butterChicken, DISH.cheeseburger];

for (const limit of Object.keys(BREAKS)) {
  test(`"${limit}": no pick of twelve lunches shows it, also with loved dishes that do`, async () => {
    const userId = await makeAccount({ food: [limit], loves: LOVES, price: null });
    await passOnEverything(userId, DAYS, AREAS);
    const picks = await factsOf(userId);
    expect(picks.length).toBeGreaterThanOrEqual(12);
    expect(picks.filter(BREAKS[limit]).map((p) => p.dish)).toEqual([]);
    expect(picks.filter((p) => !p.open)).toEqual([]);
  });
}

test('without limits the same lunches do show each of them, so the seven tests above can fail', async () => {
  const userId = await makeAccount({ loves: LOVES, price: null });
  await passOnEverything(userId, DAYS, AREAS);
  const picks = await factsOf(userId);
  for (const limit of Object.keys(BREAKS)) expect(picks.some(BREAKS[limit]), limit).toBe(true);
  expect(picks.filter((p) => !p.open)).toEqual([]);
});

test('all seven limits together: each pick keeps them all, or Nosh says what got in the way', async () => {
  const food = Object.keys(BREAKS);
  const userId = await makeAccount({ food, loves: [], price: null });
  await passOnEverything(userId, DAYS, AREAS);
  expect((await factsOf(userId)).filter((p) => food.some((l) => BREAKS[l](p))).map((p) => p.dish)).toEqual([]);
  const last = await ask<Session>(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: '2027-03-12#lunch', area: 'san-mateo' }, { now: at('2027-03-12', '11:30') });
  if (!last.current_proposal) expect(last.nothing_fits?.blocked_by ?? []).toContain('food_limits');
});

for (const price of [1500, 2000, 2500]) {
  test(`a limit of $${price / 100}: every pick has a listed price within it`, async () => {
    const userId = await makeAccount({ price, loves: LOVES });
    await passOnEverything(userId, DAYS, AREAS);
    const picks = await factsOf(userId);
    expect(picks.length).toBeGreaterThanOrEqual(12);
    expect(picks.filter((p) => p.price_cents === null || p.price_cents > price)).toEqual([]);
  });
}

test('within a lunch: three picks at most, never one dish twice, and three restaurants', async () => {
  const userId = await makeAccount({ price: null, loves: LOVES });
  await passOnEverything(userId, DAYS, AREAS);
  const picks = await factsOf(userId);
  for (const day of DAYS) {
    const mine = picks.filter((p) => p.window === `${day}#lunch`);
    expect(mine.length, day).toBeLessThanOrEqual(3);
    expect(new Set(mine.map((p) => p.dish_id)).size, day).toBe(mine.length);
    expect(new Set(mine.map((p) => p.place)).size, day).toBe(mine.length);
  }
});

test('a chain does not come before the independent restaurants', async () => {
  const userId = await makeAccount({ price: null, loves: [DISH.padThai] });
  await passOnEverything(userId, DAYS);
  const first = (await factsOf(userId)).filter((p) => p.sequence_number === 1);
  expect(first.filter((p) => p.chain).length).toBeLessThan(first.length / 2);
});

test('on a holiday there is no pick', async () => {
  const userId = await makeAccount();
  const s = await ask<Session>(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: '2027-01-01#lunch', area: AREA }, { now: at('2027-01-01', '11:30') });
  expect(s.current_proposal).toBeNull();
  expect(s.nothing_fits?.blocked_by).toContain('holiday');
});

test('nothing fits: the app says what got in the way, offers a higher price for this lunch only, and no food limit', async ({ phone }) => {
  const { page } = phone;
  // None of the app's own amounts is so low that nothing is left, so the API sets it.
  const userId = await makeAccount({ price: 500, loves: [] });
  await openAs(phone, userId);
  const today = page.getByTestId('today-layer');
  await expect(today).toContainText('Nothing fits');
  await expect(today).toContainText('What got in the way');
  await expect(today).toContainText('your price limit');
  await expect(today).not.toContainText(/drop|remove|anyway/i);
  await phone.shot('nothing-fits');
  await expect(page.getByTestId('raise-price')).toHaveText(/^Look up to \$\d+(\.\d\d)?, just today$/);
  await page.getByTestId('raise-price').click();
  await pickInFront(phone);
  await phone.shot('after-a-price-raise');
  const [pick] = await factsOf(userId);
  expect(pick.price_cents).toBeGreaterThan(500);
  // For this lunch only.
  const after = await ask<{ meals: { price_limit_cents: number }[] }>(userId, 'GET', '/v1/me/meal-schedule');
  expect(after.meals[0].price_limit_cents).toBe(500);
});

test('a limit added on You takes back an open pick that breaks it', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { loves: [DISH.padThai] });
  expect((await pickInFront(phone)).dish).toBe('Pad thai');
  await openYou(phone);
  await page.getByTestId('change-limits').click();
  await page.getByTestId('limit-shellfish').click();
  await page.getByTestId('limits-done').click();
  await expect(page.getByTestId('limits-now')).toHaveText('Shellfish');
  await tab(page, 'Today').click();
  await expect.poll(async () => (await pickInFront(phone)).dish).not.toBe('Pad thai');
  await phone.shot('pick-taken-back');
  const picks = await picksOf(userId);
  expect(picks.map((p) => p.superseded_reason)).toEqual(['limits_changed', null]);
  const facts = await factsOf(userId);
  expect(BREAKS.shellfish(facts[1])).toBe(false);
});
