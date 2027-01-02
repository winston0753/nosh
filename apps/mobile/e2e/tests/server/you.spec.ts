/** You and the journal with an account: what the server has is what is shown, and every change reaches it (D068, D073, D074). */

import { randomUUID } from 'node:crypto';
import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { answerLunch, DISH, go, pickInFront, signIn, tab } from '../../support/app';
import { afterLunch, ask, begin, enjoy, forget, makeAccount, mealsOf, openAs, openYou, picksOf, toLunch, Wire, type Session } from '../../support/serverMode';
import { expect, test } from '../../support/test';

interface Schedule {
  meals: { local_window_start: string; price_limit_cents: number | null }[];
}
const lunchOf = async (userId: string) => (await ask<Schedule>(userId, 'GET', '/v1/me/meal-schedule')).meals[0];
const onboardingOf = (userId: string) => ask<{ food_limits: string[]; loved_dishes: { id: number }[] }>(userId, 'GET', '/v1/me/onboarding');

/** One lunch eaten on an earlier day, without the page.  Returns the meal's number. */
async function eatOn(userId: string, day: string, enjoyed: boolean | null, other?: string): Promise<{ id: string; dish: string }> {
  const s = await ask<Session>(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: `${day}#lunch`, area: 'san-mateo-downtown' }, { now: at(day, '11:30') });
  const pick = s.current_proposal;
  if (!pick?.dish) throw new Error('no pick');
  await ask(userId, 'POST', `/v1/proposals/${pick.id}/responses`, { response: 'go', client_event_id: `${pick.id}:go` }, { now: at(day, '11:31') });
  const what = other ? { outcome: 'ate_other', dish_name: other } : { outcome: 'ate_pick' };
  const meal = await ask<{ id: string }>(userId, 'POST', '/v1/meals', { proposal_id: pick.id, ...what }, { now: at(day, '13:00') });
  await ask(userId, 'POST', `/v1/meals/${meal.id}/enjoyment`, { enjoyed }, { now: at(day, '13:01') });
  return { id: meal.id, dish: pick.dish.name };
}

test('a lunch that was answered is in the journal, and counted', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { loves: [] });
  const { dish, place } = await pickInFront(phone);
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).toContainText('No lunches yet');
  await phone.shot('you-empty');
  await tab(page, 'Today').click();
  await go(phone);
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await openYou(phone);
  const you = page.getByTestId('you-layer');
  await expect(you).toContainText(dish);
  await expect(you).toContainText(`${place} · Tue, Mar 9`);
  await expect(you).toContainText('New to you');
  await expect(you).toContainText('Enjoyed');
  await expect(page.getByTestId('you-title')).toContainText('1');
  await phone.shot('you-one-lunch');
  await expect(you).toContainText('Enjoyed at lunch'); // now among the loved dishes
  await page.getByTestId('see-journal').click();
  await expect(page.getByText('1 dish logged · 1 new to you · 1 restaurant')).toBeVisible();
  await phone.shot('journal');
  expect(await mealsOf(userId)).toHaveLength(1);
});

test('the journal shows what the account has: other dishes, a skipped question, and no lunch for "did not go"', async ({ phone }) => {
  const { page } = phone;
  const userId = await makeAccount({ loves: [] });
  const one = await eatOn(userId, '2027-03-02', true);
  const two = await eatOn(userId, '2027-03-03', false);
  await eatOn(userId, '2027-03-04', null, 'Our secret family stew');
  await openAs(phone, userId);
  await phone.open('/personal/history');
  await expect(page.getByText('3 dishes logged', { exact: false })).toBeVisible();
  for (const words of [one.dish, two.dish, 'Our secret family stew', 'Instead of the pick', 'Not for me', 'Enjoyed']) {
    await expect(page.getByText(words, { exact: true }).first(), words).toBeVisible();
  }
  await phone.shot('journal-three');
  // Newest first.
  const text = await page.locator('body').innerText();
  expect(text.indexOf('Our secret')).toBeLessThan(text.indexOf(two.dish));
  await forget(userId);
});

test('a correction is added, not written over, and changes the journal and the count', async ({ phone }) => {
  const { page } = phone;
  const userId = await makeAccount({ loves: [] });
  const { id, dish } = await eatOn(userId, '2027-03-08', true);
  await openAs(phone, userId);
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).toContainText(dish);
  const key = randomUUID();
  const fix = { key, outcome: 'didnt_go', enjoyed: null };
  await ask(userId, 'POST', `/v1/meals/${id}/corrections`, fix);
  await ask(userId, 'POST', `/v1/meals/${id}/corrections`, fix); // the same one again
  const [meal] = await mealsOf(userId);
  expect(meal.outcome).toBe('ate_pick'); // the first answer is untouched
  expect(meal.events.map((e) => e.kind)).toHaveLength(2);
  await phone.open();
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).toContainText('No lunches yet');
});

test('the same dish on two days is one dish tried', async ({ phone }) => {
  const { page } = phone;
  const userId = await makeAccount({ loves: [] });
  await eatOn(userId, '2027-03-02', true, 'Pad thai');
  await eatOn(userId, '2027-03-03', true, 'pad thai');
  await eatOn(userId, '2027-03-04', true, 'Palak paneer');
  const meals = await ask<{ is_new: boolean }[]>(userId, 'GET', '/v1/meals');
  expect(meals.filter((m) => m.is_new)).toHaveLength(2);
  await openAs(phone, userId);
  await openYou(phone);
  await expect(page.getByTestId('you-title')).toHaveText('3 lunches so far');
  await expect(page.getByTestId('you-counts')).toContainText(/\b2 dishes/);
  await phone.shot('you-two-dishes');
});

test('settings reach the account, and are there after a new installation', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { loves: [DISH.padThai, DISH.tonkotsu] });
  await openYou(phone);
  await page.getByTestId('change-price').click();
  await expect(page.getByTestId('price-limit')).toBeVisible();
  await phone.shot('change-price');
  await page.getByTestId('price-1500').click();
  await page.getByTestId('price-done').click();
  await expect(page.getByTestId('price-now')).toHaveText('$15');
  await page.getByTestId('change-limits').click();
  await phone.shot('change-limits');
  await page.getByTestId('limit-beef').click();
  await page.getByTestId('limit-spicy').click();
  await page.getByTestId('limits-done').click();
  await expect(page.getByTestId('limits-now')).toHaveText('Beef, Spicy food');
  await page.getByTestId('change-time').click();
  await phone.shot('change-time');
  await page.getByTestId('slot-780').click();
  await expect(page.getByTestId('you-layer').getByTestId('lunch-time')).toHaveText('1:00 PM');
  await page.getByTestId(`unlove-${DISH.tonkotsu}`).click();
  await expect(page.getByTestId(`loved-${DISH.tonkotsu}`)).toHaveCount(0);
  await phone.shot('you-settings');

  const saved = async () => {
    const { food_limits, loved_dishes } = await onboardingOf(userId);
    const { local_window_start, price_limit_cents } = await lunchOf(userId);
    return [food_limits.sort(), loved_dishes.map((d) => d.id), local_window_start.slice(0, 5), price_limit_cents];
  };
  await expect.poll(saved).toEqual([['beef', 'spicy'], [DISH.padThai], '13:00', 1500]);

  await phone.reinstall();
  await signIn(phone, userId);
  await page.getByTestId('area-pick').click();
  await page.getByTestId('area-san-mateo-downtown').click();
  await openYou(phone);
  await expect(page.getByTestId('price-now')).toHaveText('$15');
  await expect(page.getByTestId('limits-now')).toHaveText('Beef, Spicy food');
  await expect(page.getByTestId('you-layer').getByTestId('lunch-time')).toHaveText('1:00 PM');
  await expect(page.getByTestId(`loved-${DISH.tonkotsu}`)).toHaveCount(0);
});

test('"Change pinned dishes" saves with Done, and not with Back', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await openYou(phone);
  await page.getByRole('button', { name: 'Change pinned dishes' }).click();
  await page.getByTestId(`dish-${DISH.cheeseburger}`).click();
  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('you-layer')).toBeVisible();
  expect((await onboardingOf(userId)).loved_dishes.map((d) => d.id)).toEqual([DISH.padThai]);
  await page.getByRole('button', { name: 'Change pinned dishes' }).click();
  await page.getByTestId(`dish-${DISH.cheeseburger}`).click();
  await phone.shot('change-pins');
  await page.getByTestId('pins-done').click();
  await expect(page.getByTestId(`loved-${DISH.cheeseburger}`)).toBeVisible();
  await expect.poll(async () => (await onboardingOf(userId)).loved_dishes.map((d) => d.id)).toEqual([DISH.padThai, DISH.cheeseburger]);
});

test('two quick removals of loved dishes do not lose one another', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { loves: [DISH.padThai, DISH.tonkotsu, DISH.butterChicken] });
  await openYou(phone);
  await page.getByTestId(`unlove-${DISH.tonkotsu}`).click();
  await page.getByTestId(`unlove-${DISH.butterChicken}`).click(); // Playwright waits until it can be pressed
  await expect.poll(async () => (await onboardingOf(userId)).loved_dishes.map((d) => d.id)).toEqual([DISH.padThai]);
});

test('yesterday’s lunch can still be answered, and lands on its own day', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const { dish } = await pickInFront(phone);
  await go(phone);
  await toLunch(phone, at(WEDNESDAY, '11:30'));
  await page.getByTestId('pending-banner').click();
  await phone.shot('yesterday');
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone, 'enjoy-no');
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).toContainText('Tue, Mar 9');
  await expect(page.getByTestId('you-layer')).toContainText(dish);
  await expect(page.getByTestId('you-layer')).toContainText('Not for me');
  expect((await mealsOf(userId)).map((m) => [m.outcome, m.events.at(-1)?.enjoyed])).toEqual([['ate_pick', false]]);
  expect((await picksOf(userId)).map((p) => p.window)).toEqual([`${TUESDAY}#lunch`, `${WEDNESDAY}#lunch`]);
  await forget(userId);
});

test('the credit names OpenStreetMap’s contributors and the Open Database License, and its address opens (PR 46)', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  await openYou(phone);
  const credit = page.getByTestId('credit').filter({ hasText: 'OpenStreetMap' });
  await expect(credit).toHaveCount(1);
  await expect(credit).toContainText('© OpenStreetMap contributors');
  await expect(credit).toContainText('Open Database License');
  await expect(credit).toContainText('openstreetmap.org/copyright');
  await expect(credit).toHaveAttribute('role', 'link');
  await credit.scrollIntoViewIfNeeded();
  await phone.shot('credits');
  await credit.click();
  await expect.poll(() => phone.opened).toEqual(['https://openstreetmap.org/copyright']);
});

test('after Go: the ways out open a map, the restaurant’s website and delivery apps, and no position', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  await go(phone);
  const wire = new Wire(page);
  for (const id of ['dine-in', 'takeout', 'delivery']) {
    await page.getByTestId(id).click();
    await phone.wait(1);
  }
  await phone.shot('delivery');
  expect(phone.opened.length).toBeGreaterThanOrEqual(2);
  expect(phone.opened[0]).toContain('maps.apple.com');
  expect(wire.of('POST', '/responses')).toEqual([]);
});

test('two people who did not enjoy a dish somewhere pause it there for everybody, until one of them leaves (D068)', async () => {
  // A dish and a restaurant that no other test counts on.
  const [DORO, area] = [101, 'san-mateo'];
  const people = await Promise.all([1, 2, 3].map(() => makeAccount({ loves: [DORO] })));
  const offers = async (userId: string, day: string) => {
    const now = at(day, '11:30');
    const { options } = await ask<{ options: { dish_id: number }[] }>(userId, 'POST', '/v1/suggestion-options', { meal_window_key: `${day}#lunch`, area }, { now });
    return options.some((o) => o.dish_id === DORO);
  };
  expect(await offers(people[2], '2027-03-05')).toBe(true);
  for (const userId of people.slice(0, 2)) {
    const now = at('2027-03-04', '11:30');
    const s = await ask<Session>(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: '2027-03-04#lunch', area }, { now });
    expect(s.current_proposal?.dish?.id).toBe(DORO);
    const id = s.current_proposal?.id;
    await ask(userId, 'POST', `/v1/proposals/${id}/responses`, { response: 'go', client_event_id: `${id}:go` }, { now });
    const meal = await ask<{ id: string }>(userId, 'POST', '/v1/meals', { proposal_id: id, outcome: 'ate_pick' }, { now });
    await ask(userId, 'POST', `/v1/meals/${meal.id}/enjoyment`, { enjoyed: false }, { now });
  }
  expect(await offers(people[2], '2027-03-05')).toBe(false);
  await forget(people[0]);
  expect(await offers(people[2], '2027-03-05')).toBe(true);
  await forget(people[1]);
});
