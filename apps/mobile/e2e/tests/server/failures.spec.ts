/** When the API is down, slow, refuses, or the phone is offline: something sensible is said, and nothing is lost or done twice (D048, D067, D074). */

import { DISH, go, pickInFront, signIn, tab } from '../../support/app';
import { ask, begin, makeAccount, openAs, openYou, picksOf, rowsOf, sql, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

const API = /\/v1\//;

/** Every request of the app gets lost for now. The retries of one request take two seconds. */
const lost = (phone: Phone) => phone.failApi({ path: API }, { status: 503 });
const back = (phone: Phone) => phone.page.unrouteAll({ behavior: 'wait' });

test('the API is down when a known account opens the app: it says so, and "Try again" brings the pick', async ({ phone }) => {
  const { page } = phone;
  const userId = await makeAccount();
  await lost(phone);
  await openAs(phone, userId);
  const today = page.getByTestId('today-layer');
  await expect(today).toContainText('Nosh is having trouble');
  await phone.shot('api-down');
  await openYou(phone); // You is not lost
  await phone.shot('api-down-you');
  await expect(page.getByTestId('sign-out')).toBeVisible();
  await tab(page, 'Today').click();
  await back(phone);
  await page.getByTestId('try-again').click();
  await pickInFront(phone);
  expect(await picksOf(userId)).toHaveLength(1);
});

test('no connection at start, with a pick from before: it is shown, and the line says that it is the last one loaded', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  const before = await pickInFront(phone);
  await phone.goOffline();
  await phone.open();
  expect(await pickInFront(phone)).toEqual(before);
  const line = page.getByRole('button', { name: /No connection/ });
  await expect(line).toBeVisible();
  await phone.shot('offline-with-pick');
  await phone.goOnline();
  await line.click();
  await expect(line).toHaveCount(0);
});

test('the API is down when somebody new signs in: a way to try again and a way out', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await lost(phone);
  await signIn(phone);
  await expect(page.getByTestId('failed')).toBeVisible();
  await phone.shot('api-down-new');
  await back(phone);
  await page.getByTestId('try-again').click();
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  await phone.reinstall();
  await lost(phone);
  await signIn(phone);
  await page.getByTestId('failed').getByTestId('sign-out').click();
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
});

test('a slow first answer: the app says that the server may be waking up, and opens one lunch', async ({ phone }) => {
  const { page } = phone;
  const userId = await makeAccount();
  await phone.slowApi({ path: '/suggestion-sessions', method: 'POST' }, 5000);
  await openAs(phone, userId);
  const today = page.getByTestId('today-layer');
  await expect(today).toContainText('One moment');
  await phone.wait(5);
  await expect(today).toContainText('server may be waking up');
  await phone.shot('waking-up');
  await pickInFront(phone);
  expect(await picksOf(userId)).toHaveLength(1);
});

test('the reply to Another and to Go is lost: each is sent again, and the database has one of each', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  let losses = 0;
  await page.route(/\/v1\/proposals\/[^/]+\/responses$/, async (route) => {
    if (losses >= 1) return route.fallback();
    losses += 1;
    await route.fetch(); // the server has it
    await route.abort('connectionreset');
  });
  const wire = new Wire(page);
  await page.getByTestId('another').click();
  await expect.poll(async () => (await picksOf(userId)).length).toBe(2);
  await phone.wait(1);
  await expect(page.getByTestId('passing')).toHaveCount(0);
  await expect.poll(() => wire.of('POST', '/responses').length).toBe(2);
  losses = 0;
  await go(phone);
  await phone.wait(2);
  await expect.poll(() => wire.of('POST', '/responses').length).toBe(4);
  expect((await picksOf(userId)).map((p) => p.response)).toEqual(['another', 'go']);
  expect(await phone.alerts()).toEqual([]);
  const bodies = wire.of('POST', '/responses').map((s) => (JSON.parse(s.body ?? '{}') as { client_event_id: string }).client_event_id);
  expect(new Set(bodies).size).toBe(2); // a repeat has the same key
});

test('the sign-in ends in the middle of the day: the app says so, and the way back in loses nothing', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const before = await pickInFront(phone);
  await phone.failApi({ path: API }, { status: 401, code: 'unauthorized' });
  await page.getByTestId('another').click();
  const { title, message } = await phone.answerAlert(/signed out/i);
  expect(`${title} ${message}`).toContain('not saved');
  expect(await pickInFront(phone)).toEqual(before);
  const line = page.getByRole('button', { name: /signed out/i });
  await phone.open();
  await expect(line.or(page.getByTestId('sign-in-again')).first()).toBeVisible();
  await phone.shot('signed-out-by-the-server');
  await line.or(page.getByTestId('sign-in-again')).first().click();
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  await back(phone);
  await signIn(phone, userId);
  expect(await pickInFront(phone)).toEqual(before);
  expect((await picksOf(userId)).map((p) => p.response)).toEqual([null]);
});

test.describe('offline', () => {
  /** What is asked of the user after a change that did not arrive. Everything in the account stays as it was. */
  async function unchanged(phone: Phone, userId: string, work: () => Promise<unknown>): Promise<void> {
    const look = async () => [
      await rowsOf(userId),
      await picksOf(userId),
      await ask(userId, 'GET', '/v1/me/onboarding'),
      await ask(userId, 'GET', '/v1/me/meal-schedule'),
    ];
    const before = await look();
    await phone.goOffline();
    await work();
    expect(await look()).toEqual(before);
  }

  for (const [button, after] of [['another', 'another'], ['not-today', 'not_today'], ['go', 'go']] as const) {
    test(`${button}: an alert, the pick stays, and the second try is saved once`, async ({ phone }) => {
      const { page } = phone;
      const userId = await begin(phone);
      const before = await pickInFront(phone);
      await unchanged(phone, userId, async () => {
        await page.getByTestId(button).click();
        await phone.wait(6);
        await phone.wait(2);
        await phone.wait(2);
        await phone.answerAlert('No connection');
        expect(await pickInFront(phone)).toEqual(before);
      });
      await phone.shot(`offline-${button}`);
      await phone.goOnline();
      await page.getByTestId(button).click();
      if (button !== 'another') await phone.wait(6);
      await expect.poll(async () => (await picksOf(userId))[0].response).toBe(after);
      const [{ n }] = await sql<{ n: number }>(
        'SELECT count(*)::int AS n FROM proposal_responses r JOIN proposals p ON p.id = r.proposal_id JOIN suggestion_sessions s ON s.id = p.suggestion_session_id WHERE s.user_id = $1::text::uuid',
        [userId],
      );
      expect(n).toBe(1);
    });
  }

  test('changes on You: each says that it was not saved, shows what the account has, and the next try works', async ({ phone }) => {
    const { page } = phone;
    const userId = await begin(phone, { loves: [DISH.padThai, DISH.tonkotsu], price: 2500 });
    await openYou(phone);
    await unchanged(phone, userId, async () => {
      for (const [open, choose, done, root] of [
        ['change-price', 'price-1500', 'price-done', 'price-limit'],
        ['change-limits', 'limit-pork', 'limits-done', 'food-limits'],
      ]) {
        await page.getByTestId(open).click();
        await page.getByTestId(choose).click();
        await page.getByTestId(done).click();
        await phone.wait(3);
        await expect(page.getByTestId('problem')).toContainText('connection');
        await phone.shot(`offline-${open}`);
        await page.getByTestId(`${root}-back`).click();
        await expect(page.getByTestId('you-layer')).toBeVisible();
      }
      await page.getByTestId('change-time').click();
      await page.getByTestId('slot-780').click();
      await phone.wait(3);
      await phone.answerAlert('No connection');
      await expect(page.getByTestId('you-layer').getByTestId('lunch-time')).toHaveText('12:15 PM');
      await page.getByTestId(`unlove-${DISH.tonkotsu}`).click();
      await phone.wait(3);
      await phone.answerAlert('No connection');
      await expect(page.getByTestId(`loved-${DISH.tonkotsu}`)).toBeVisible();
      await page.getByTestId('erase-data').click();
      await phone.answerAlert('Erase my data', 'Erase');
      await phone.wait(3);
      const { message } = await phone.answerAlert('Something went wrong');
      expect(message).toContain('could not confirm');
      await expect(page.getByTestId('you-title')).toBeVisible();
    });
    await expect(page.getByTestId('price-now')).toHaveText('$25');
    await expect(page.getByTestId('limits-now')).toHaveText('Nothing. You eat everything.');
    await phone.goOnline();
    await page.getByTestId('change-price').click();
    await page.getByTestId('price-1500').click();
    await page.getByTestId('price-done').click();
    await expect(page.getByTestId('price-now')).toHaveText('$15');
  });

  test('another area: the choice is kept, Today says that there is no connection, and the pick comes afterwards', async ({ phone }) => {
    const { page } = phone;
    const userId = await begin(phone);
    await openYou(phone);
    await phone.goOffline();
    await page.getByTestId('change-area').click();
    await page.getByTestId('area-burlingame-millbrae').click();
    await expect(page.getByTestId('area-name')).toHaveText('Burlingame and Millbrae');
    await tab(page, 'Today').click();
    await phone.wait(3);
    await expect(page.getByTestId('home')).toContainText('No connection');
    await phone.shot('offline-another-area');
    await phone.goOnline();
    await page.getByTestId('try-again').or(page.getByRole('button', { name: /No connection/ })).first().click();
    await expect.poll(async () => (await sql<{ area: string }>('SELECT area FROM suggestion_sessions WHERE user_id = $1::text::uuid', [userId]))[0].area).toBe('burlingame-millbrae');
    await pickInFront(phone);
  });
});

test('a double tap on "Erase" and on a setting sends one request', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await openYou(phone);
  const wire = new Wire(page);
  await phone.slowApi({ path: '/v1/me/meal-schedule', method: 'PUT' }, 800);
  await page.getByTestId('change-price').click();
  await page.getByTestId('price-1500').click();
  await page.getByTestId('price-done').dblclick();
  await expect(page.getByTestId('price-now')).toHaveText('$15');
  expect(wire.of('PUT', '/me/meal-schedule')).toHaveLength(1);
  await phone.slowApi({ path: '/v1/me/product-data', method: 'DELETE' }, 800);
  await page.getByTestId('erase-data').dblclick();
  await phone.answerAlert('Erase my data', 'Erase');
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  expect(wire.of('DELETE', '/me/product-data')).toHaveLength(1);
  expect(await rowsOf(userId)).toEqual({});
});
