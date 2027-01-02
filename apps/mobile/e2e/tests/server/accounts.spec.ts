/** Signing in and out, two accounts on one phone, and one account on two phones (D061, D074). */

import { randomUUID } from 'node:crypto';
import { at, TUESDAY } from '../../support/clock';
import { answerLimits, answerLunch, DISH, go, onboard, pickInFront, signIn, tab } from '../../support/app';
import { afterLunch, begin, call, enjoy, makeAccount, mealsOf, openYou, picksOf, rowsOf, signOut, sql, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

const stored = ({ page }: Phone) => page.evaluate(() => JSON.stringify({ ...localStorage }));

test('sign-in refuses what is not a user number, and sends nothing', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  const wire = new Wire(page);
  for (const wrong of ['', 'winter', '1234']) {
    await page.getByTestId('user-id').fill(wrong);
    await page.getByTestId('dev-go').click();
    await expect(page.getByTestId('problem')).toBeVisible();
  }
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  expect(wire.all).toEqual([]);
  await phone.shot('sign-in-refused');
});

test('signing out asks first; afterwards the app stays signed out, also after a restart and by a deep link', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await openYou(phone);
  await page.getByTestId('sign-out').click();
  await phone.answerAlert('Sign out?', 'Cancel');
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await signOut(phone);
  const wire = new Wire(page);
  for (const route of ['/', '/personal', '/personal/history', '/personal/settings', '/personal/account?edit=food', '/personal/onboarding?mode=edit']) {
    await phone.open(route);
    await expect(page.getByTestId('dev-sign-in'), route).toBeVisible();
  }
  expect(wire.all.filter((s) => s.headers.authorization)).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('token')))).toEqual([]);
  expect(Object.keys(await rowsOf(userId))).toContain('suggestion_sessions'); // nothing was deleted
});

test('two accounts on one phone: picks, journal, loved dishes, limits and price never mix', async ({ phone }) => {
  const { page } = phone;
  const first = await begin(phone, { loves: [DISH.padThai], food: ['pork'], price: 2000 });
  const before = await pickInFront(phone);
  await go(phone);
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).toContainText('Somewhere Thai');
  await phone.shot('first-account');
  await signOut(phone);

  const second = await makeAccount({ loves: [DISH.butterChicken], food: ['beef', 'fish'], price: 1500 });
  const wire = new Wire(page);
  await signIn(phone, second);
  await pickInFront(phone);
  // Not even for a moment: everything drawn from here on is the second account's.
  await expect(page.getByTestId('home')).not.toContainText(before.place);
  await openYou(phone);
  const you = page.getByTestId('you-layer');
  await expect(page.getByTestId('limits-now')).toHaveText('Beef, Fish');
  await expect(page.getByTestId('price-now')).toHaveText('$15');
  await expect(page.getByTestId('loved-list')).toContainText('Butter chicken');
  await expect(you).not.toContainText('Pad thai');
  await expect(you).not.toContainText('Somewhere Thai');
  await phone.shot('second-account');
  await phone.open('/personal/history');
  await expect(page.getByText('0 dishes logged')).toBeVisible();
  expect(new Set(wire.all.map((s) => s.headers.authorization))).toEqual(new Set([`Bearer ${second}`]));
  expect(await mealsOf(second)).toEqual([]);

  await phone.open();
  await signOut(phone);
  await signIn(phone, first);
  await openYou(phone);
  await expect(page.getByTestId('limits-now')).toHaveText('Pork');
  await expect(page.getByTestId('price-now')).toHaveText('$20');
  await expect(you).toContainText('Somewhere Thai');
  await expect(you).not.toContainText('Butter chicken');
  expect(await picksOf(first)).toHaveLength(1);
  expect(await mealsOf(first)).toHaveLength(1);
});

test('somebody new on a phone that had an account starts without that one’s dishes', async ({ phone }) => {
  const { page } = phone;
  await begin(phone, { loves: [DISH.cheeseburger, DISH.padThai] });
  await signOut(phone);
  const second = await signIn(phone);
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('area-pick').click();
  await page.getByTestId('area-burlingame-millbrae').click();
  await expect(page.getByTestId('pins-skip')).toBeVisible(); // shown only while nothing is pinned
  await page.getByTestId(`dish-${DISH.tonkotsu}`).click();
  await page.getByTestId('pins-continue').click();
  await page.getByTestId('nudge-no').click();
  await answerLimits(phone);
  await pickInFront(phone);
  const loved = await sql<{ dish_id: number }>('SELECT dish_id FROM user_loved_dishes WHERE user_id = $1::text::uuid', [second]);
  expect(loved.map((l) => l.dish_id)).toEqual([DISH.tonkotsu]);
});

test('a second phone: welcomed back, asked only for the area, and everything else is there', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { loves: [DISH.padThai, DISH.tonkotsu], food: ['dairy'], price: 2000 });
  const { dish, place } = await pickInFront(phone);
  await go(phone);
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);

  await phone.reinstall();
  await signIn(phone, userId);
  await expect(page.getByTestId('welcome-back')).toBeVisible();
  await page.getByTestId('area-pick').click();
  await page.getByTestId('area-san-mateo-downtown').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await openYou(phone);
  const you = page.getByTestId('you-layer');
  await expect(you).toContainText(dish);
  await expect(you).toContainText(place);
  await expect(page.getByTestId('limits-now')).toHaveText('Dairy');
  await expect(page.getByTestId('price-now')).toHaveText('$20');
  await expect(page.getByTestId('loved-list')).toContainText('Tonkotsu ramen');
  await phone.shot('second-phone-you');
  expect(await mealsOf(userId)).toHaveLength(1);
  expect(await picksOf(userId)).toHaveLength(1);
});

test('Go on one phone is final on the other', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const { dish, place } = await pickInFront(phone);
  await go(phone);
  await phone.reinstall();
  await signIn(phone, userId);
  await page.getByTestId('area-pick').click();
  await page.getByTestId('area-burlingame-millbrae').click();
  await expect(page.getByTestId('today-layer')).toContainText(`${dish} at ${place}`);
  await expect(page.getByTestId('go')).toHaveCount(0);
  await expect(page.getByTestId('another')).toHaveCount(0);
  expect((await picksOf(userId)).map((p) => [p.response, p.area])).toEqual([['go', 'san-mateo-downtown']]);
});

test('"Erase my data" empties the account; signing in again starts from the beginning', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  const other = await makeAccount();
  await openYou(phone);
  await page.getByTestId('erase-data').click();
  const { message } = await phone.answerAlert('Erase my data', 'Erase');
  expect(message).toContain('cannot be undone');
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  expect(await rowsOf(userId)).toEqual({});
  expect(await sql('SELECT 1 FROM profiles WHERE id::text = $1', [userId]).catch(() => [])).toEqual([]);
  expect(Object.keys(await rowsOf(other)).length).toBeGreaterThan(0);
  expect(await stored(phone)).not.toContain('Somewhere Thai');
  await signIn(phone, userId);
  await onboard(phone, { loves: [DISH.tonkotsu] });
  await answerLimits(phone);
  await pickInFront(phone);
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).not.toContainText('Somewhere Thai');
  expect(await mealsOf(userId)).toEqual([]);
});

test('"Delete my account" says that it is not available here, and deletes nothing', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const before = await rowsOf(userId);
  await openYou(phone);
  await page.getByTestId('delete-account').click();
  await phone.answerAlert('Delete my account', 'Delete');
  expect((await phone.answerAlert('Something went wrong')).message).toContain('Nothing was deleted');
  expect(await rowsOf(userId)).toEqual(before);
  await tab(page, 'Today').click();
  await pickInFront(phone);
});

test('another user cannot read or answer somebody’s pick or meal', async ({ phone }) => {
  const userId = await begin(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '13:00'));
  const stranger = await makeAccount();
  const [{ id }] = await picksOf(userId);
  const tries = [
    await call(stranger, 'POST', '/v1/meals', { proposal_id: id, outcome: 'ate_pick' }),
    await call(stranger, 'POST', `/v1/proposals/${id}/responses`, { response: 'another', client_event_id: randomUUID() }),
    await call(stranger, 'GET', `/v1/meals/options?proposal_id=${id}`),
  ];
  for (const t of tries) expect([403, 404]).toContain(t.status);
  expect(await mealsOf(userId)).toEqual([]);
});
