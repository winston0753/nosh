/** Onboarding with an account (D063, D064, D074): area, loved dishes, the nudge, seven food limits and the price limit. */

import { answerLimits, DISH, onboard, pickInFront, signIn, tab } from '../../support/app';
import { ask, factsOf, openYou, sql, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';

const SEVEN = ['meat_and_fish', 'pork', 'beef', 'fish', 'shellfish', 'dairy', 'spicy'];

const profileOf = async (userId: string) => {
  const limits = await sql<{ food_limit: string }>('SELECT * FROM user_food_limits WHERE user_id = $1::text::uuid', [userId]);
  const loved = await sql<{ dish_id: number }>('SELECT * FROM user_loved_dishes WHERE user_id = $1::text::uuid', [userId]);
  const [lunch] = await sql<{ price_limit_cents: number | null }>('SELECT price_limit_cents FROM meal_schedules WHERE user_id = $1::text::uuid', [userId]);
  return { limits: limits.length, loved: loved.map((l) => l.dish_id).sort((a, b) => a - b), price: lunch?.price_limit_cents };
};

test('seven food limits, no allergy setting, and the sentence about allergies', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  const userId = await signIn(phone);
  await onboard(phone);
  const screen = page.getByTestId('food-limits');
  await expect(screen.getByRole('checkbox')).toHaveCount(7);
  for (const id of SEVEN) await expect(page.getByTestId(`limit-${id}`)).toBeVisible();
  await expect(screen).toContainText('Nosh goes by how a dish is usually made. If you have an allergy, always check with the restaurant.');
  await expect(screen).not.toContainText(/\b(nuts?|gluten|vegan|halal|kosher)\b/i);
  await expect(page.getByTestId('limits-done')).toContainText('I eat everything');
  for (const id of SEVEN) await page.getByTestId(`limit-${id}`).click();
  await expect(page.getByTestId('limits-done')).toContainText('Leave out 7');
  await phone.shot('food-limits-all');
  // Off and on again.
  await page.getByTestId('limit-spicy').click();
  await expect(page.getByTestId('limits-done')).toContainText('Leave out 6');
  await page.getByTestId('limit-spicy').click();
  await page.getByTestId('limits-done').click();
  await page.getByTestId('price-done').click();
  await expect(page.getByTestId('home')).toBeVisible();
  expect(await profileOf(userId)).toEqual({ limits: 7, loved: [DISH.padThai], price: 2500 });
  expect((await ask<{ food_limits: string[] }>(userId, 'GET', '/v1/me/onboarding')).food_limits.sort()).toEqual([...SEVEN].sort());
});

test('the price limit is in dollars, $25 to start with, and "Any price" is none', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  const userId = await signIn(phone);
  await onboard(phone);
  await page.getByTestId('limits-done').click();
  await expect(page.getByTestId('price-2500')).toHaveCSS('border-top-width', '5px'); // the chosen one; a browser is not told (controls.spec.ts)
  await expect(page.getByTestId('price-limit')).toContainText('before tax and tip');
  for (const p of ['$15', '$20', '$25', 'Any price']) await expect(page.getByTestId('price-limit')).toContainText(p);
  await page.getByTestId('price-any').click();
  // Back to the food limits and forward again keeps the answers of both.
  await page.getByTestId('price-limit-back').click();
  await page.getByTestId('limit-pork').click();
  await page.getByTestId('limits-done').click();
  await page.getByTestId('price-any').click();
  await page.getByTestId('price-done').click();
  await pickInFront(phone);
  expect(await profileOf(userId)).toEqual({ limits: 1, loved: [DISH.padThai], price: null });
});

test('a dish found by search is pinned with the others, and counts as loved', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  const userId = await signIn(phone);
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('area-pick').click();
  await page.getByTestId('area-san-mateo-downtown').click();
  await page.getByTestId(`dish-${DISH.tonkotsu}`).click();
  await page.getByTestId('find-dish').click();
  await page.getByTestId('search-input').fill('palak');
  await expect(page.getByTestId('hit-64')).toBeVisible();
  await phone.shot('search');
  await page.getByTestId('hit-64').click(); // pins it, and closes the search
  await page.getByTestId('find-dish').click();
  await page.getByTestId('search-input').fill('zzzz nothing');
  await phone.wait(2);
  await expect(page.locator('[data-testid^="hit-"]')).toHaveCount(0);
  await phone.shot('search-nothing');
  await page.getByTestId('search-done').click();
  await expect(page.getByTestId('pins-continue')).toContainText('2');
  await phone.shot('pinned-from-search');
  await page.getByTestId('pins-continue').click();
  await page.getByTestId('nudge-no').click();
  await answerLimits(phone);
  await pickInFront(phone);
  expect((await profileOf(userId)).loved).toEqual([DISH.tonkotsu, 64]);
  await openYou(phone);
  await expect(page.getByTestId('loved-list')).toContainText('Palak paneer');
});

test('pinning can be skipped: the first pick is then a well-known dish', async ({ phone }) => {
  await phone.open();
  const userId = await signIn(phone);
  await onboard(phone, { loves: [] });
  await answerLimits(phone);
  await pickInFront(phone);
  expect((await profileOf(userId)).loved).toEqual([]);
  const [{ pick_kind }] = await sql<{ pick_kind: string }>(
    'SELECT p.pick_kind FROM proposals p JOIN suggestion_sessions s ON s.id = p.suggestion_session_id WHERE s.user_id = $1::text::uuid', [userId],
  );
  expect(pick_kind).toBe('well_known');
});

test('the area chosen is the area of the picks', async ({ phone }) => {
  await phone.open();
  const userId = await signIn(phone);
  await onboard(phone, { area: 'san-mateo', loves: [DISH.padThai] });
  await answerLimits(phone);
  await pickInFront(phone);
  expect((await factsOf(userId)).map((p) => p.area)).toEqual(['san-mateo']);
});

test('an area without enough dishes cannot be picked', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await signIn(phone);
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('area-pick').click();
  await expect(page.getByTestId('area-san-mateo')).toBeVisible();
  await expect(page.getByTestId('area-daly-city')).toHaveCount(0);
});

test('a reload in the middle: nothing is half saved, every step can be done again, and it ends with a pick', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  const userId = await signIn(phone);
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  await phone.open();
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  await page.getByTestId('welcome-start').click();
  await expect(page.getByTestId('area-step')).toBeVisible();
  await phone.open();
  await onboard(phone, { onStep: async (step) => void (step === 'nudge' && (await phone.still())) });
  await expect(page.getByTestId('food-limits')).toBeVisible();
  await page.getByTestId('limit-beef').click();
  await phone.open();
  // Still signed in, and the account is still asked what it does not eat.
  await expect(page.getByTestId('food-limits').or(page.getByTestId('welcome-title'))).toBeVisible();
  await phone.shot('reload-in-the-limits');
  expect(await profileOf(userId)).toEqual({ limits: 0, loved: [], price: undefined });
  if (await page.getByTestId('welcome-title').isVisible()) await onboard(phone);
  await answerLimits(phone, { food: ['beef'], price: 2000 });
  // Onboarding was over before the restart, so this pick comes face down, like those of every later lunch.
  await page.getByTestId('turn-over').click();
  await pickInFront(phone);
  expect(await profileOf(userId)).toEqual({ limits: 1, loved: [DISH.padThai], price: 2000 });
});

test('the last step without a connection: a plain sentence, the answers stay, and the next try works', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  const userId = await signIn(phone);
  await onboard(phone);
  await page.getByTestId('limit-pork').click();
  await page.getByTestId('limits-done').click();
  await page.getByTestId('price-2000').click();
  await phone.goOffline();
  await page.getByTestId('price-done').click();
  await phone.wait(3);
  await expect(page.getByTestId('problem')).toBeVisible();
  await phone.shot('onboarding-offline');
  await expect(page.getByTestId('problem')).toContainText('connection');
  await expect(page.getByTestId('price-2000')).toHaveCSS('border-top-width', '5px'); // the chosen one; a browser is not told (controls.spec.ts)
  await phone.goOnline();
  await page.getByTestId('price-done').click();
  await pickInFront(phone);
  expect(await profileOf(userId)).toEqual({ limits: 1, loved: [DISH.padThai], price: 2000 });
});

test('a double tap on the last step saves once', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await signIn(phone);
  await onboard(phone);
  await page.getByTestId('limits-done').click();
  const wire = new Wire(page);
  await phone.slowApi({ path: '/v1/me/meal-schedule', method: 'PUT' }, 1000);
  await page.getByTestId('price-done').dblclick();
  await pickInFront(phone);
  expect(wire.of('PUT', '/me/meal-schedule')).toHaveLength(1);
  expect(wire.of('PUT', '/me/onboarding')).toHaveLength(1);
});

test('"Yes, remind me" plans the nudge and "No" does not', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await signIn(phone);
  await onboard(phone, { nudge: true });
  await answerLimits(phone);
  await pickInFront(phone);
  await expect.poll(async () => (await phone.notifications()).length).toBeGreaterThan(0);
  await openYou(phone);
  await expect(page.getByTestId('reminder').getByRole('switch').or(page.getByRole('switch', { name: 'Lunch nudge on weekdays' })).first()).toBeChecked();
  await page.getByTestId('reminder').click();
  await expect.poll(async () => (await phone.notifications()).length).toBe(0);
  await tab(page, 'Today').click();
});
