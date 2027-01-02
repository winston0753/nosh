/**
 * After-lunch answers that wait (D078): what reviewers of the change asked about, and its rules about refusals. Each
 * test says what should happen. `test.fail()` stands right before the one expectation that the app does not meet.
 */

import { at, TUESDAY } from '../../support/clock';
import { answerLunch, go, pickInFront, tab } from '../../support/app';
import {
  afterLunch, ANSWERS, ask, begin, eatOther, enjoy, mealsOf, openAs, openYou, picksOf, rowsOf, seedStorage, signOut, stored, triesOver, Wire,
} from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

/** An account on "On your way" at one o'clock, on the first question. */
async function atTheQuestion(phone: Phone): Promise<string> {
  const userId = await begin(phone);
  await go(phone);
  await afterLunch(phone);
  return userId;
}

test('a. Go at noon, then a start without a connection at 15:05: today’s lunch can still be answered', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  await phone.waitUntil(at(TUESDAY, '12:00'));
  await go(phone);
  await phone.goOffline();
  await phone.waitUntil(at(TUESDAY, '15:05'));
  await phone.open();
  await expect(tab(page, 'Today')).toBeVisible();
  await expect(page.getByTestId('today-layer')).toContainText('No connection');
  await phone.shot('offline-start-after-three');
  // Expected (D078, default 10): a way to answer. Actual: after 15:00 the app is on tomorrow's lunch and reads only that one from the phone.
  test.fail();
  await expect(page.getByTestId('pending-banner').or(page.getByTestId('did-you-eat'))).toBeInViewport();
});

test('a2. the same while the app stays open: the question is still there after 15:00', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '13:00'));
  await expect.poll(async () => (await picksOf(userId))[0].response).toBe('go');
  await phone.goOffline();
  await phone.waitUntil(at(TUESDAY, '15:05'));
  await page.getByTestId('pending-banner').click();
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await phone.goOnline();
  await phone.wait(60);
  await expect.poll(async () => (await mealsOf(userId))[0]?.events.at(-1)?.enjoyed).toBe(true);
});

test('b. typed words longer than the server takes: said at once, not "saved" and refused later', async ({ phone }) => {
  const { page } = phone;
  const userId = await atTheQuestion(phone);
  await phone.goOffline();
  await eatOther(phone);
  await page.getByTestId('other-type').fill('A very long name of a dish '.repeat(6).trim()); // 161 characters
  await page.getByTestId('other-save').click();
  await expect.poll(async () => (await stored(phone))?.[userId]?.length ?? (await phone.alerts()).length).toBe(1);
  await phone.shot('offline-long-words');
  const [kept] = ((await stored(phone))?.[userId] ?? []) as { answer: { dish_name: string } }[];
  // Expected: no more than 120 characters can be given, or a message now. Actual: "Saved on this phone", and refused once there is a connection.
  test.fail();
  expect(kept?.answer.dish_name.length ?? 0).toBeLessThanOrEqual(120);
});

test('b2. what the server refuses later is said in one alert, and the question is open again', async ({ phone }) => {
  const { page } = phone;
  const userId = await atTheQuestion(phone);
  await phone.goOffline();
  await eatOther(phone);
  await page.getByTestId('other-type').fill('A very long name of a dish '.repeat(6).trim());
  await page.getByTestId('other-save').click();
  await enjoy(phone);
  await phone.goOnline();
  await phone.wait(60);
  const { message } = await phone.answerAlert('Your answer was not saved');
  expect(message).toContain('no longer on this phone');
  await phone.shot('after-a-refusal');
  await expect.poll(() => stored(phone)).toBeNull();
  await phone.wait(700);
  expect(await phone.alerts()).toHaveLength(1);
  expect(await mealsOf(userId)).toEqual([]);
  await page.getByTestId('other-back').click();
  await tab(page, 'Today').click();
  await phone.shot('the-question-again');
  await page.getByTestId('did-you-eat').click();
  await answerLunch(phone, 'ate-pick');
  await expect.poll(async () => (await mealsOf(userId)).map((m) => m.outcome)).toEqual(['ate_pick']);
});

for (const [status, code] of [[422, 'validation_error'], [404, 'not_found'], [403, 'forbidden']] as const) {
  test(`c. a refusal by Nosh, ${status} ${code}: one alert, and the answer is gone from the phone`, async ({ phone }) => {
    const { page } = phone;
    const userId = await atTheQuestion(phone);
    const wire = new Wire(page);
    await phone.failApi({ path: /\/v1\/meals$/, method: 'POST' }, { status, code });
    await answerLunch(phone, 'ate-pick');
    await phone.answerAlert('Your answer was not saved');
    await expect.poll(() => stored(phone)).toBeNull();
    await phone.wait(20);
    await phone.wait(700);
    expect(await phone.alerts()).toHaveLength(1);
    expect(wire.answers).toHaveLength(1);
    await expect(page.getByTestId('kept-note')).toHaveCount(0);
    expect(await mealsOf(userId)).toEqual([]);
  });
}

const PASSING = [
  { name: '401', status: 401, code: 'http_401' },
  { name: '429', status: 429, code: 'too_many' },
  { name: '500', status: 500, code: 'internal_error' },
  { name: '503', status: 503 },
  { name: '404 without a code of Nosh', status: 404 },
];
for (const { name, status, code } of PASSING) {
  test(`c. ${name} never drops the answer`, async ({ phone }) => {
    const { page } = phone;
    const userId = await atTheQuestion(phone);
    await phone.failApi({ path: /\/v1\/meals$/, method: 'POST' }, { status, code });
    await answerLunch(phone, 'ate-pick');
    await enjoy(phone);
    for (const pause of [35, 65, 125, 305]) {
      await phone.wait(pause);
      expect((await stored(phone))?.[userId]).toHaveLength(1);
    }
    await expect(page.getByTestId('payoff').getByTestId('kept-note')).toBeVisible();
    expect(await phone.alerts()).toEqual([]);
    await page.unrouteAll({ behavior: 'wait' });
    await phone.wait(610);
    await expect.poll(async () => (await mealsOf(userId))[0]?.events.at(-1)?.enjoyed).toBe(true);
    await expect.poll(() => stored(phone)).toBeNull();
  });
}

const GO = { dishId: 31, dishName: 'Pad thai', restaurant: 'Somewhere Thai (Invented)', address: '5 Pretend Pl', website: null, price: '15.50', why: '', isNew: false, minute: 735 };
const DAMAGED: [name: string, book: (userId: string, proposalId: string) => string][] = [
  ['not JSON', () => '{"broken": ['],
  ['a list', () => '[1, 2]'],
  ['no time', (u, p) => JSON.stringify({ [u]: [{ windowKey: `${TUESDAY}#lunch`, proposalId: p, go: GO, answer: { outcome: 'ate_pick' }, dish: null, meal: null, enjoyment: null }] })],
  ['two without a time', (u, p) => JSON.stringify({
    [u]: [TUESDAY, '2027-03-08'].map((day, i) => ({
      windowKey: `${day}#lunch`, proposalId: i ? '11111111-1111-4111-8111-111111111111' : p, go: GO, answer: { outcome: 'ate_pick' }, dish: null, meal: null, enjoyment: { enjoyed: true },
    })),
  })],
  ['an empty card', (u, p) => JSON.stringify({ [u]: [{ windowKey: `${TUESDAY}#lunch`, proposalId: p, at: 7, go: {}, answer: { outcome: 'ate_pick' }, dish: null, meal: null, enjoyment: null }] })],
];
for (const [name, book] of DAMAGED) {
  test(`d. damaged answers on the phone, ${name}: the app starts, and You and Erase work`, async ({ phone }) => {
    const { page } = phone;
    const userId = await begin(phone);
    await go(phone);
    await expect.poll(async () => (await picksOf(userId))[0].response).toBe('go');
    const [{ id }] = await picksOf(userId);
    // What is stored must be read before it is sent.
    await phone.goOffline();
    await seedStorage(phone, { [ANSWERS]: book(userId, id) });
    await phone.open();
    if (name === 'two without a time') {
      // Expected: the app starts. Actual: it crashes while it sorts the answers by their time ("localeCompare" of undefined), so nothing can be reached.
      await phone.shot('two-answers-without-a-time');
      test.fail();
      await expect(tab(page, 'You')).toBeVisible({ timeout: 5000 });
    }
    await openYou(phone);
    await page.getByTestId('see-journal').or(page.getByTestId('journal-again')).first().waitFor();
    await phone.goOnline();
    await page.getByTestId('erase-data').click();
    await phone.answerAlert('Erase my data', 'Erase');
    await expect(page.getByTestId('dev-sign-in')).toBeVisible();
    expect(Object.keys((await stored(phone)) ?? {})).not.toContain(userId);
  });
}

test('e. the note does not move the buttons of "Did you enjoy it?" under the finger', async ({ phone }) => {
  const { page } = phone;
  await atTheQuestion(phone);
  await phone.goOffline();
  // Slower than the note: it comes 1.5 s after the answer, when the user is about to tap.
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
  const spots = async () =>
    Object.fromEntries(
      await Promise.all(
        ['enjoy-yes', 'enjoy-no', 'enjoy-skip'].map(async (id) => [id, Math.round((await page.getByTestId(id).boundingBox())?.y ?? NaN)] as const),
      ),
    );
  expect(await page.getByTestId('kept-note').count(), 'measured before the note').toBe(0);
  const before = await spots();
  await expect(page.getByTestId('kept-note')).toBeVisible();
  await phone.still();
  const after = await spots();
  await phone.shot('note-under-enjoyment');
  const shift = before['enjoy-yes'] - after['enjoy-yes'];
  console.log(`The note moves the buttons up by ${shift} px`);
  test.info().annotations.push({ type: 'the buttons move up by', description: `${shift} px` });
  // Expected: nothing moves. Actual: the sheet is fixed at the bottom and grows by the note, so the buttons move up.
  test.fail();
  expect(after).toEqual(before);
});

test.describe('f. "Delete my account" with an answer that waits', () => {
  async function waiting(phone: Phone): Promise<{ userId: string; wire: Wire }> {
    const wire = new Wire(phone.page);
    const userId = await atTheQuestion(phone);
    await phone.failApi({ path: /\/v1\/meals(\/[^/]+\/enjoyment)?$/, method: 'POST' }, { status: 503 });
    await answerLunch(phone, 'ate-pick');
    await enjoy(phone);
    await triesOver(wire);
    return { userId, wire };
  }

  test('the server cannot delete (503): nothing is deleted, and the answer is still sent', async ({ phone }) => {
    const { page } = phone;
    const { userId } = await waiting(phone);
    await openYou(phone);
    await page.getByTestId('delete-account').click();
    await phone.answerAlert('Delete my account', 'Delete');
    const { message } = await phone.answerAlert('Something went wrong');
    expect(message).toBe('Account deletion is not available right now. Nothing was deleted.');
    await expect(page.getByTestId('you-title')).toBeInViewport();
    expect((await stored(phone))?.[userId]).toHaveLength(1);
    expect(Object.keys(await rowsOf(userId))).toContain('profiles');
    await page.unrouteAll({ behavior: 'wait' });
    await phone.wait(610);
    await expect.poll(async () => (await mealsOf(userId))[0]?.events.at(-1)?.enjoyed).toBe(true);
  });

  test('the server deletes: the answer is gone too, and never sent', async ({ phone }) => {
    const { page } = phone;
    const { userId, wire } = await waiting(phone);
    // In place of the sign-in service, which this computer does not have: the server's own deletion of the data, and its 204.
    await page.route('**/v1/me/account', async (route) => {
      await ask(userId, 'DELETE', '/v1/me/product-data');
      await route.fulfill({ status: 204 });
    });
    const sent = wire.answers.length;
    await openYou(phone);
    await page.getByTestId('delete-account').click();
    await phone.answerAlert('Delete my account', 'Delete');
    await expect(page.getByTestId('dev-sign-in')).toBeVisible();
    expect(await stored(phone)).toBeNull();
    await page.unrouteAll({ behavior: 'wait' });
    await phone.wait(1300);
    await phone.open();
    await expect(page.getByTestId('dev-sign-in')).toBeVisible();
    await phone.wait(1300);
    expect(wire.answers).toHaveLength(sent);
    expect(await rowsOf(userId)).toEqual({});
    const left = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(left).not.toContain(userId);
  });
});

test('another account’s answer stays when one erases its data', async ({ phone }) => {
  const { page } = phone;
  const other = '22222222-2222-4222-8222-222222222222';
  const userId = await begin(phone);
  const entry = { windowKey: `${TUESDAY}#lunch`, proposalId: other, at: '2027-03-09T20:00:00.000Z', go: GO, answer: { outcome: 'ate_pick' }, dish: null, meal: null, enjoyment: null };
  await seedStorage(phone, { [ANSWERS]: JSON.stringify({ [other]: [entry] }) });
  await openAs(phone, userId);
  await pickInFront(phone);
  await openYou(phone);
  await page.getByTestId('erase-data').click();
  await phone.answerAlert('Erase my data', 'Erase');
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  expect(await stored(phone)).toEqual({ [other]: [entry] });
});

test('another phone answered first, with another dish: its answer stands, and the enjoyment is not sent', async ({ phone }) => {
  const { page } = phone;
  const userId = await atTheQuestion(phone);
  const [{ id, dish_id: picked }] = await picksOf(userId);
  await phone.goOffline();
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  const { dishes } = await ask<{ dishes: { id: number; name: string }[] }>(userId, 'GET', `/v1/meals/options?proposal_id=${id}`);
  await ask(userId, 'POST', '/v1/meals', { proposal_id: id, outcome: 'ate_other', dish_id: dishes[0].id });
  const wire = new Wire(page);
  await phone.goOnline();
  await phone.wait(60);
  await expect.poll(() => stored(phone)).toBeNull();
  const meals = await mealsOf(userId);
  expect(meals.map((m) => m.dish_id)).toEqual([dishes[0].id]);
  expect(dishes[0].id).not.toBe(picked);
  expect(meals[0].events.some((e) => e.enjoyment_answered)).toBe(false);
  expect(wire.answers.filter((a) => a.what === 'enjoyed')).toEqual([]);
  await phone.shot('answered-on-another-phone');
  // "Did you enjoy it?" is open again, about the dish that the server has.
  await expect(page.getByTestId('enjoy-yes').or(page.getByTestId('did-you-enjoy'))).toHaveCount(1);
  await expect(page.getByTestId('today-layer')).toContainText(dishes[0].name);
});

test('the phone cannot write the answer down: the question stays, and a message says so', async ({ phone }) => {
  const { page } = phone;
  const userId = await atTheQuestion(phone);
  const wire = new Wire(page);
  await page.evaluate((key) => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      if (k === key) throw new DOMException('The phone is full', 'QuotaExceededError');
      real.call(this, k, v);
    };
  }, ANSWERS);
  await answerLunch(phone, 'ate-pick');
  await phone.answerAlert(/Could not save/);
  await expect(page.getByTestId('ate-pick')).toBeInViewport();
  await expect(page.getByTestId('kept-note')).toHaveCount(0);
  expect(wire.answers).toEqual([]);
  expect(await mealsOf(userId)).toEqual([]);
});

test('signing out says that an answer waits, and only then', async ({ phone }) => {
  await begin(phone);
  expect(await signOut(phone)).toBe('Your lunches stay in your account.');
});
