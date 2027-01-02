/**
 * After-lunch answers that wait (D078): what reviewers of the change asked about, and its rules about refusals. Each
 * test says what should happen.
 */

import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { answerLunch, go, pickInFront, tab } from '../../support/app';
import {
  afterLunch, ANSWERS, ask, begin, eatOther, enjoy, LUNCH, mealsOf, openAs, openYou, picksOf, rowsOf, seedStorage, signOut, stored, storedGoes, triesOver,
  Wire,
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

test('a. Go at noon, then a start without a connection at 15:05: today’s lunch can still be answered, and is sent later', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const { dish } = await pickInFront(phone);
  await phone.waitUntil(at(TUESDAY, '12:00'));
  await go(phone);
  await expect.poll(async () => (await picksOf(userId))[0].response).toBe('go');
  const [{ id }] = await picksOf(userId);
  await expect.poll(async () => (await storedGoes(phone))?.goes).toEqual([expect.objectContaining({ windowKey: LUNCH, proposalId: id, answered: false })]);
  await phone.goOffline();
  await phone.waitUntil(at(TUESDAY, '15:05'));
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText('No connection');
  await expect(page.getByTestId('pending-banner')).toBeInViewport();
  await phone.shot('offline-start-after-three');
  await page.getByTestId('pending-banner').click();
  await expect(page.getByTestId('question')).toBeInViewport();
  await expect(page.getByTestId('today-words')).toContainText(dish);
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('kept-note')).toBeVisible();
  await enjoy(phone);
  await phone.shot('offline-start-after-three-answered');
  expect((await stored(phone))?.[userId]).toEqual([expect.objectContaining({ windowKey: LUNCH, proposalId: id })]);
  // A second start: the question does not come back.
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText('No connection');
  await expect(page.getByTestId('pending-banner')).toHaveCount(0);

  await phone.goOnline();
  await phone.wait(60);
  await expect.poll(async () => (await mealsOf(userId)).map((m) => [m.proposal_id, m.outcome, m.dish, m.events.at(-1)?.enjoyed])).toEqual([[id, 'ate_pick', dish, true]]);
  await expect.poll(() => stored(phone)).toBeNull();
  await expect.poll(async () => (await storedGoes(phone))?.goes.map((g) => g.answered)).toEqual([true]);
  expect(await phone.alerts()).toEqual([]);
});

test('a3. a Go given on another phone cannot be answered without a connection after 15:00, and can with one', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const [{ id }] = await picksOf(userId);
  await ask(userId, 'POST', `/v1/proposals/${id}/responses`, { response: 'go', client_event_id: `${id}:go` });
  await phone.open(); // this phone learns of it from the server
  await expect(page.getByTestId('today-layer')).toContainText('On your way');
  await phone.goOffline();
  await phone.waitUntil(at(TUESDAY, '15:05'));
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText('No connection');
  await phone.wait(60);
  // As D078 says under "Consequences": only if Go was given on this phone.
  await expect(page.getByTestId('pending-banner')).toHaveCount(0);
  await expect(page.getByTestId('did-you-eat')).toHaveCount(0);
  expect((await storedGoes(phone))?.goes ?? []).toEqual([]);
  await phone.shot('offline-start-go-elsewhere');
  await phone.goOnline();
  await phone.open();
  await page.getByTestId('pending-banner').click();
  await answerLunch(phone, 'ate-pick');
  await expect.poll(async () => (await mealsOf(userId)).map((m) => m.outcome)).toEqual(['ate_pick']);
});

for (const [name, refresh] of [
  ['is started again', (phone: Phone) => phone.open()],
  [
    'comes back to the front',
    async (phone: Phone) => {
      await phone.wait(61); // it asks again for what is older than a minute
      await phone.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    },
  ],
] as const) {
  test(`a5. a Go that never arrived, then Go on another dish on a second phone: when the first phone ${name}, it never asks about its own dish`, async ({ phone }) => {
    const { page } = phone;
    const userId = await begin(phone);
    const own = await pickInFront(phone);
    const wire = new Wire(page);
    const lost = /\/v1\/proposals\/[^/]+\/responses$/;
    await page.route(lost, (route) => route.abort('connectionreset'));
    await page.getByTestId('go').click();
    await phone.wait(6);
    await expect.poll(() => wire.of('POST', '/responses').length).toBe(3);
    await phone.answerAlert('No connection');
    await page.unroute(lost);
    const [{ id }] = await picksOf(userId);

    // The second phone passes on that dish and goes for the next one.
    const answer = (pick: string, response: string) =>
      ask<{ next_proposal: { id: string } | null }>(userId, 'POST', `/v1/proposals/${pick}/responses`, { response, client_event_id: `${pick}:${response}` });
    const next = (await answer(id, 'another')).next_proposal?.id as string;
    await answer(next, 'go');
    expect((await picksOf(userId)).map((p) => [p.id, p.response])).toEqual([[id, 'another'], [next, 'go']]);

    await refresh(phone);
    await expect(page.getByTestId('today-layer')).toContainText('On your way');
    await expect(page.getByTestId('did-you-eat')).toBeVisible(); // it knows the second phone's dish
    await expect(page.getByTestId('today-layer')).not.toContainText(own.dish);
    expect((await storedGoes(phone))?.goes ?? []).toEqual([]);

    await phone.goOffline();
    await phone.waitUntil(at(TUESDAY, '15:05'));
    await phone.open();
    await expect(page.getByTestId('today-layer')).toContainText('No connection');
    await phone.wait(60);
    await expect(page.getByTestId('pending-banner')).toHaveCount(0);
    await expect(page.getByTestId('did-you-eat')).toHaveCount(0);
    expect(JSON.stringify((await storedGoes(phone)) ?? {})).not.toContain(id);

    // With a connection it asks, about the dish of the second phone.
    await phone.goOnline();
    await phone.open();
    await page.getByTestId('pending-banner').click();
    await expect(page.getByTestId('today-words')).not.toContainText(own.dish);
    await answerLunch(phone, 'ate-pick');
    await expect.poll(async () => (await mealsOf(userId)).map((m) => [m.proposal_id, m.outcome])).toEqual([[next, 'ate_pick']]);
  });
}

test.describe('a4. the remembered Go', () => {
  // With a location, so that there is one to leak.
  test.use({ geolocation: { latitude: 37.56593, longitude: -122.32391, accuracy: 10 }, permissions: ['geolocation'] });

  test('holds no position, token or email address, and goes when its day ends', async ({ phone }) => {
    const { page } = phone;
    const userId = await begin(phone, { settings: { area: { id: 'san-mateo-downtown', follow: true } } });
    await phone.open(); // `begin` leaves out onboarding, so the first start had no list of areas to find the phone in
    await expect(page.getByTestId('pick-info')).toContainText(/\d+\smin\swalk/); // the phone knows the distance
    await go(phone);
    await expect.poll(async () => (await storedGoes(phone))?.goes.length).toBe(1);
    const kept = (await storedGoes(phone)) as NonNullable<Awaited<ReturnType<typeof storedGoes>>>;
    // The account's number is there to tell accounts apart.  It is also the token of the developer sign-in, and only of that.
    expect(Object.keys(kept).sort()).toEqual(['goes', 'userId']);
    expect(kept.userId).toBe(userId);
    const [entry] = kept.goes;
    expect(Object.keys(entry).sort()).toEqual(['answered', 'at', 'go', 'proposalId', 'windowKey']);
    const card = ['dishId', 'dishName', 'restaurant', 'address', 'city', 'website', 'price', 'why', 'isNew', 'minute'];
    expect(Object.keys(entry.go).filter((k) => !card.includes(k))).toEqual([]);
    const text = JSON.stringify(kept.goes);
    expect(text).not.toContain(userId);
    expect(text).not.toMatch(/\b3[78]\.\d{2,}|12[12]\.\d{2,}|latitude|longitude|position|distance|walk|token|bearer|@/i);

    await phone.waitUntil(at(TUESDAY, '23:50'));
    expect((await storedGoes(phone))?.goes).toHaveLength(1);
    await phone.waitUntil(at(WEDNESDAY, '00:01'));
    await expect.poll(async () => (await storedGoes(phone))?.goes).toEqual([]);
  });

  test('also goes at the first start after its day', async ({ phone }) => {
    const { page } = phone;
    await begin(phone);
    await go(phone);
    await expect.poll(async () => (await storedGoes(phone))?.goes.length).toBe(1);
    await seedStorage(phone, {}); // closes the app
    await phone.wait(24 * 3600);
    expect((await storedGoes(phone))?.goes).toHaveLength(1);
    await phone.open();
    await expect(tab(page, 'You')).toBeVisible();
    await expect.poll(async () => (await storedGoes(phone))?.goes).toEqual([]);
  });

  for (const how of ['signing out', 'Erase my data'] as const) {
    test(`goes with ${how}`, async ({ phone }) => {
      const { page } = phone;
      await begin(phone);
      await go(phone);
      await expect.poll(async () => (await storedGoes(phone))?.goes.length).toBe(1);
      if (how === 'signing out') await signOut(phone);
      else {
        await openYou(phone);
        await page.getByTestId('erase-data').click();
        await phone.answerAlert('Erase my data', 'Erase');
        await expect(page.getByTestId('dev-sign-in')).toBeVisible();
      }
      await expect.poll(() => storedGoes(phone)).toBeNull();
      await phone.wait(60);
      expect(await storedGoes(phone)).toBeNull();
    });
  }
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

const LONG = 'A very long name of a dish '.repeat(6).trim(); // 161 characters
const REFUSED: [name: string, typed: string, message: string][] = [
  ['161 characters', LONG, 'That name is too long. Please use up to 120 characters.'],
  ['121 characters', 'x'.repeat(121), 'That name is too long. Please use up to 120 characters.'],
  ['a control character', 'Pad\u0007 thai', 'Nosh can’t read some of those characters. Please type the dish again.'],
  ['half an emoji', 'Soup \ud83c', 'Nosh can’t read some of those characters. Please type the dish again.'],
  ['only characters that show nothing', '\u200b\u200b', 'Nosh can’t read some of those characters. Please type the dish again.'],
];
/** As `fill`, which would turn half an emoji into a question mark on its way to the browser. */
const typeUnits = ({ page }: Phone, words: string) =>
  page.getByTestId('other-type').evaluate((field, units) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, String.fromCharCode(...units));
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, [...Array(words.length).keys()].map((i) => words.charCodeAt(i)));

for (const [name, typed, words] of REFUSED) {
  test(`b. typed words that the server never takes, ${name}: said at once, and nothing is kept or sent`, async ({ phone }) => {
    const { page } = phone;
    const userId = await atTheQuestion(phone);
    const wire = new Wire(page);
    await phone.goOffline();
    await eatOther(phone);
    await typeUnits(phone, typed);
    await page.getByTestId('other-save').click();
    const { message } = await phone.answerAlert('Could not save');
    expect(message).toBe(words);
    if (typed === LONG) await phone.shot('offline-long-words');
    expect(await stored(phone)).toBeNull();
    await expect(page.getByTestId('other-panel')).toBeVisible(); // still on the question, with what was typed
    expect(await page.getByTestId('other-type').inputValue()).toBe(typed);
    await expect(page.getByTestId('kept-note')).toHaveCount(0);
    await phone.goOnline();
    await phone.wait(60);
    expect(wire.answers).toEqual([]);
    expect(await mealsOf(userId)).toEqual([]);
    expect(await phone.alerts()).toHaveLength(1);

    // A name that is fine goes through from there.
    await page.getByTestId('other-type').fill('x'.repeat(120));
    await page.getByTestId('other-save').click();
    await expect.poll(async () => (await mealsOf(userId)).map((m) => m.dish_name)).toEqual(['x'.repeat(120)]);
  });
}

test('b. only spaces: the button does nothing', async ({ phone }) => {
  const { page } = phone;
  const userId = await atTheQuestion(phone);
  await eatOther(phone);
  await page.getByTestId('other-type').fill('    ');
  await expect(page.getByTestId('other-save')).toBeDisabled();
  await page.getByTestId('other-save').click({ force: true });
  await phone.wait(5);
  await expect(page.getByTestId('other-panel')).toBeVisible();
  expect(await stored(phone)).toBeNull();
  expect(await phone.alerts()).toEqual([]);
  expect(await mealsOf(userId)).toEqual([]);
});

test('b2. what the server refuses later is said in one alert, and the question is open again', async ({ phone }) => {
  const { page } = phone;
  const userId = await atTheQuestion(phone);
  await phone.goOffline();
  await eatOther(phone);
  await page.getByTestId('other-type').fill('Grandma’s secret casserole');
  await page.getByTestId('other-save').click();
  await enjoy(phone);
  // The phone refuses what it knows the server never takes, so the refusal is made up here.
  await phone.goOnline();
  await phone.failApi({ path: /\/v1\/meals$/, method: 'POST' }, { status: 422, code: 'validation_error', times: 1 });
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
    await expect(tab(page, 'You')).toBeVisible();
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
  await phone.shot('note-over-enjoyment');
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
