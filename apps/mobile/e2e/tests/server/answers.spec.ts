/** After-lunch answers are kept on the phone until the server has them (D078): the cases its author listed. */

import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { answerLunch, go, pickInFront, signIn, tab } from '../../support/app';
import { afterLunch, begin, eatOther, enjoy, forget, makeAccount, mealsOf, openYou, signOut, stored, triesOver, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

const NOTE = 'Saved on this phone until Nosh can send it.';

/** Counts how often a part of the page appears, also for a moment between two looks of the test. */
async function watchFor({ page }: Phone, testId: string): Promise<() => Promise<number>> {
  await page.evaluate((id) => {
    const w = window as unknown as { seenTimes: number };
    w.seenTimes = 0;
    new MutationObserver(() => {
      if (document.querySelector(`[data-testid="${id}"]`)) w.seenTimes += 1;
    }).observe(document.body, { childList: true, subtree: true });
  }, testId);
  return () => page.evaluate(() => (window as unknown as { seenTimes: number }).seenTimes);
}

test('1. online: both answers are sent once each, and no note flashes', async ({ phone }) => {
  const { page } = phone;
  const wire = new Wire(page);
  const userId = await begin(phone);
  const { dish } = await pickInFront(phone);
  await go(phone);
  await afterLunch(phone);
  const seen = await watchFor(phone, 'kept-note');
  await phone.shot('after-lunch-question');
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
  await phone.shot('after-lunch-enjoyed');
  await enjoy(phone);
  await expect.poll(async () => (await mealsOf(userId)).map((m) => m.events)).toEqual([
    expect.arrayContaining([expect.objectContaining({ enjoyment_answered: true, enjoyed: true })]),
  ]);
  await phone.shot('after-lunch-payoff');
  await phone.wait(120); // nothing is sent again later either
  await expect.poll(() => stored(phone)).toBeNull();
  expect(wire.answers.map((a) => [a.what, a.status])).toEqual([['ate', 201], ['enjoyed', 200]]);
  expect(await seen()).toBe(0);
  const meals = await mealsOf(userId);
  expect(meals).toHaveLength(1);
  expect(meals[0]).toMatchObject({ outcome: 'ate_pick', dish });
  expect(await phone.alerts()).toEqual([]);
});

test('2. offline: both wait through a restart, then go out in order, once', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '13:00'));
  await phone.goOffline();
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('kept-note')).toHaveText(NOTE);
  await phone.shot('offline-enjoy-with-note');
  await enjoy(phone);
  await expect(page.getByTestId('payoff').getByTestId('kept-note')).toHaveText(NOTE);
  await phone.shot('offline-payoff');

  await phone.open();
  await expect(page.getByTestId('logged')).toBeInViewport();
  await expect(page.getByTestId('kept-note')).toBeInViewport();
  await phone.shot('offline-logged');
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).toContainText('Not sent yet');
  await phone.shot('offline-you');
  expect(await mealsOf(userId)).toEqual([]);

  const wire = new Wire(page);
  await phone.goOnline();
  // A phone is not told that the connection is back: the next try comes after the pause of the third failure at most.
  await phone.wait(60);
  await expect.poll(async () => (await mealsOf(userId))[0]?.events.some((e) => e.enjoyed === true)).toBe(true);
  await expect(page.getByTestId('you-layer')).not.toContainText('Not sent yet');
  await expect(page.getByTestId('kept-note')).toBeHidden();
  expect(wire.answers.filter((a) => a.status !== null).map((a) => [a.what, a.status])).toEqual([['ate', 201], ['enjoyed', 200]]);
  expect(await mealsOf(userId)).toHaveLength(1);
  expect(await stored(phone)).toBeNull();
  expect(await phone.alerts()).toEqual([]);
  await phone.shot('sent-you');
});

interface Variant {
  name: string;
  answer: (phone: Phone) => Promise<void>;
  enjoy?: 'enjoy-skip' | 'enjoy-no';
  meal: { outcome: string; dish_name?: unknown; dish_id?: unknown };
  enjoyment: { enjoyment_answered: boolean; enjoyed: boolean | null } | null;
  sent: string[];
}

const VARIANTS: Variant[] = [
  {
    name: 'Skip', answer: (phone) => answerLunch(phone, 'ate-pick'), enjoy: 'enjoy-skip',
    meal: { outcome: 'ate_pick' }, enjoyment: { enjoyment_answered: true, enjoyed: null }, sent: ['ate', 'enjoyed'],
  },
  {
    name: '"I didn’t go"',
    answer: async (phone) => {
      await answerLunch(phone, 'didnt-go');
      await expect(phone.page.getByTestId('question')).toContainText('No');
      await expect(phone.page.getByTestId('kept-note')).toHaveText(NOTE);
      await phone.shot('offline-didnt-go');
    },
    meal: { outcome: 'didnt_go' }, enjoyment: null, sent: ['ate'],
  },
  {
    name: 'a listed other dish',
    answer: async (phone) => {
      await eatOther(phone);
      await phone.shot('something-else');
      await phone.page.locator('[data-testid^="other-"][role="button"]:not([data-testid="other-back"]):not([data-testid="other-save"])').first().click();
    },
    enjoy: 'enjoy-no', meal: { outcome: 'ate_other', dish_id: expect.any(Number) }, enjoyment: { enjoyment_answered: true, enjoyed: false }, sent: ['ate', 'enjoyed'],
  },
  {
    name: 'typed words',
    answer: async (phone) => {
      await eatOther(phone);
      await phone.page.getByTestId('other-type').fill('Grandma’s secret casserole');
      await phone.page.getByTestId('other-save').click();
    },
    enjoy: 'enjoy-no', meal: { outcome: 'ate_other', dish_id: null, dish_name: 'Grandma\'s secret casserole' },
    enjoyment: { enjoyment_answered: true, enjoyed: false }, sent: ['ate', 'enjoyed'],
  },
];

for (const v of VARIANTS) {
  test(`3. offline, a restart, and back online: ${v.name}`, async ({ phone }) => {
    const { page } = phone;
    const before = new Wire(page);
    const userId = await begin(phone);
    await go(phone);
    // The list of the restaurant's other dishes comes with the first question.
    await afterLunch(phone);
    await expect.poll(() => before.of('GET', '/v1/meals/options').at(-1)?.status).toBe(200);
    await phone.goOffline();
    await v.answer(phone);
    if (v.enjoy) await enjoy(phone, v.enjoy);
    await expect.poll(async () => (await stored(phone))?.[userId]?.length).toBe(1);

    await phone.open();
    await expect(page.getByTestId('logged')).toBeInViewport();
    await expect(page.getByTestId('kept-note')).toBeInViewport();
    const wire = new Wire(page);
    await phone.goOnline();
    await phone.wait(60); // test 4b is about "at once"
    await expect.poll(() => stored(phone)).toBeNull();
    await expect(page.getByTestId('kept-note')).toBeHidden();
    expect(wire.answers.filter((a) => a.status !== null).map((a) => a.what)).toEqual(v.sent);
    const meals = await mealsOf(userId);
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject(v.meal);
    const last = meals[0].events.at(-1);
    if (v.enjoyment) expect(last).toMatchObject(v.enjoyment);
    else expect(meals[0].events.some((e) => e.enjoyment_answered)).toBe(false);
    await openYou(phone);
    await expect(page.getByTestId('you-layer')).not.toContainText('Not sent yet');
    expect(await phone.alerts()).toEqual([]);
    await forget(userId);
  });
}

test('4. a cold start without a connection after Go: lunch can be answered, and is sent later', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const { dish, place } = await pickInFront(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '13:00'));
  await phone.goOffline();
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText(`${dish} at ${place}`);
  await phone.shot('offline-start-going');
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await phone.shot('offline-start-payoff');
  await phone.goOnline();
  await phone.wait(60); // test 4b is about "at once"
  await expect.poll(async () => (await mealsOf(userId)).map((m) => [m.outcome, m.dish, m.events.at(-1)?.enjoyed])).toEqual([['ate_pick', dish, true]]);
  await expect.poll(() => stored(phone)).toBeNull();
  await expect(page.getByTestId('kept-note')).toBeHidden();
  expect(await phone.alerts()).toEqual([]);
});

test('4b. after such a start, "online" from the browser sends the answer at once', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '13:00'));
  await phone.goOffline();
  await phone.open();
  const wire = new Wire(page);
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await triesOver(wire);
  await phone.goOnline();
  // Expected (D078, default 4): sent when the browser says so. Actual: TanStack's onlineManager starts as "online"
  // whatever the browser says, so "online" is no change to it and it tells nobody (useAnswers.ts). The answer waits for
  // the next pause or for another request that works.
  // Web only, so it cannot delay an answer on an iPhone: React Native has no "online" event and the app has no
  // NetInfo, so onlineManager never speaks up there. What counts there is coming back to the front
  // (AppState), a request that works, and the pauses, which tests 2 to 4 wait for.
  test.fail();
  await expect.poll(async () => (await mealsOf(userId)).length, { timeout: 5000 }).toBe(1);
});

test('5. the server saves the answer but its reply is lost: one meal, and no error', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await afterLunch(phone);
  let lost = 0;
  await page.route(/\/v1\/meals(\/[^/]+\/enjoyment)?$/, async (route) => {
    if (route.request().method() !== 'POST' || lost >= 2) return route.fallback();
    lost += 1;
    const saved = await route.fetch(); // it arrives, and is saved
    expect(saved.status()).toBeLessThan(300);
    return route.abort('connectionreset');
  });
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await expect.poll(async () => (await mealsOf(userId))[0]?.events.at(-1)?.enjoyed, { timeout: 20_000 }).toBe(true);
  await expect.poll(() => stored(phone), { timeout: 20_000 }).toBeNull();
  expect(lost).toBe(2);
  expect(await mealsOf(userId)).toHaveLength(1);
  await expect(page.getByTestId('kept-note')).toBeHidden();
  expect(await phone.alerts()).toEqual([]);
  await openYou(phone);
  await expect(page.getByTestId('you-title')).toHaveText('1 lunch so far');
});

test('6. errors of the server: the tries spread out, and the rest of the app works', async ({ phone }) => {
  const { page } = phone;
  const wire = new Wire(page);
  const userId = await begin(phone);
  await go(phone);
  await afterLunch(phone);
  await phone.failApi({ path: /\/v1\/meals$/, method: 'POST' }, { status: 500 });
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('kept-note')).toBeVisible();
  await enjoy(phone);
  // Other requests that work bring a try forward only after a failure to connect, not after a 500.
  const tries = () => wire.answers.filter((a) => a.what === 'ate');
  await expect.poll(() => tries().length).toBeGreaterThan(1);
  // The second answer asked for a second try, so the next one comes after the second pause.
  const pauses = [30, 60, 120, 300, 600, 600];
  for (const pause of pauses) {
    const before = tries().length;
    // The pause begins when the app has read the reply. A jump of the clock before that would not count for it.
    await expect.poll(() => tries().at(-1)?.status).toBe(500);
    await new Promise((done) => setTimeout(done, 300));
    await phone.wait(pause - 5);
    // Everything else is still there.
    await tab(page, 'You').click();
    await expect(page.getByTestId('you-title')).toBeInViewport();
    await tab(page, 'Map').click();
    await phone.wait(6);
    await expect.poll(() => tries().length, { message: `a try ${pause} s after the last one` }).toBeGreaterThan(before);
  }
  const at0 = tries().map((t) => t.at);
  const gaps = at0.slice(1).map((t, i) => Math.round((t - at0[i]) / 1000));
  test.info().annotations.push({ type: 'seconds between tries', description: gaps.join(', ') });
  const steady = gaps.slice(-pauses.length);
  for (let i = 1; i < steady.length; i += 1) expect(steady[i]).toBeGreaterThanOrEqual(steady[i - 1] - 3);
  expect(steady.at(-1)).toBeGreaterThanOrEqual(595);
  expect(await phone.alerts()).toEqual([]);

  await openYou(phone);
  await page.getByTestId('change-price').click();
  await page.getByTestId('price-3000').click();
  await page.getByTestId('price-done').click();
  await expect(page.getByTestId('price-now').filter({ visible: true })).toHaveText('$30');
  expect(await mealsOf(userId)).toEqual([]);
  expect((await stored(phone))?.[userId]).toHaveLength(1);

  await page.unrouteAll({ behavior: 'wait' });
  await phone.wait(605);
  await expect.poll(async () => (await mealsOf(userId)).length).toBe(1);
  await expect.poll(() => stored(phone)).toBeNull();
});

test('7. an answer that waits belongs to its account only, through sign-out and back', async ({ phone }) => {
  const { page } = phone;
  const first = await begin(phone);
  const { dish } = await pickInFront(phone);
  const second = await makeAccount({ loves: [60], food: ['shellfish', 'pork', 'beef'] });
  await go(phone);
  await afterLunch(phone);
  const wire = new Wire(page);
  await phone.goOffline();
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await expect.poll(async () => (await stored(phone))?.[first]?.length).toBe(1);
  await triesOver(wire);
  const words = await signOut(phone);
  expect(words).toContain('An answer has not been sent yet');
  await phone.goOnline();
  await phone.wait(700);
  expect(wire.answers.filter((a) => a.status !== null)).toEqual([]);

  await signIn(phone, second);
  await pickInFront(phone);
  await expect(page.getByTestId('home')).not.toContainText(dish);
  await expect(page.getByTestId('kept-note')).toHaveCount(0);
  await openYou(phone);
  await expect(page.getByTestId('you-title')).toHaveText('No lunches yet');
  await expect(page.getByTestId('you-layer')).not.toContainText('Not sent yet');
  await phone.wait(700);
  await phone.shot('second-account-you');
  expect(wire.answers.filter((a) => a.status !== null)).toEqual([]);
  expect(await mealsOf(first)).toEqual([]);
  expect(await mealsOf(second)).toEqual([]);

  expect(await signOut(phone)).not.toContain('not been sent');
  await signIn(phone, first);
  await expect.poll(async () => (await mealsOf(first)).map((m) => m.events.at(-1)?.enjoyed), { timeout: 20_000 }).toEqual([true]);
  await expect.poll(() => stored(phone)).toBeNull();
  await phone.wait(700);
  expect(wire.answers.filter((a) => a.status !== null).map((a) => [a.what, a.headers.authorization])).toEqual([
    ['ate', `Bearer ${first}`],
    ['enjoyed', `Bearer ${first}`],
  ]);
  expect(await mealsOf(second)).toEqual([]);
  expect(await mealsOf(first)).toHaveLength(1);
});

test('8. "Erase my data" removes an answer that waits, and it is never sent', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await afterLunch(phone);
  // Only the answers fail: erasing needs the server.
  const wire = new Wire(page);
  await phone.failApi({ path: /\/v1\/meals(\/[^/]+\/enjoyment)?$/, method: 'POST' }, { status: 503 });
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await expect.poll(async () => (await stored(phone))?.[userId]?.length).toBe(1);
  await triesOver(wire);
  await openYou(phone);
  await page.getByTestId('erase-data').click();
  await phone.answerAlert('Erase my data', 'Erase');
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  expect(await stored(phone)).toBeNull();
  await page.unrouteAll({ behavior: 'wait' });
  const before = wire.answers.length;
  await phone.goOffline();
  await phone.goOnline();
  await phone.wait(1200);
  await signIn(phone, userId);
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  await phone.wait(1200);
  await phone.open();
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  expect(wire.answers).toHaveLength(before);
  expect(await mealsOf(userId)).toEqual([]);
  const inStorage = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(inStorage).not.toContain('proposalId');
});

test.describe('the evening before', () => {
  test.use({ now: at(TUESDAY, '16:00') });

  test('9. tomorrow’s lunch cannot be answered', async ({ phone }) => {
    const { page } = phone;
    const userId = await begin(phone);
    await page.getByTestId('go').click();
    await phone.wait(6);
    await expect(page.getByTestId('tell-when')).toContainText('Tomorrow, after lunch, tell Nosh how it went');
    await expect(page.getByTestId('today-layer')).toContainText('Set for tomorrow');
    await expect(page.getByTestId('did-you-eat')).toHaveCount(0);
    await phone.shot('set-for-tomorrow');
    // Not by its address either.
    await phone.open(`/personal/confirm?windowKey=${encodeURIComponent(`${WEDNESDAY}#lunch`)}`);
    await expect(page.getByTestId('tell-when')).toBeInViewport();
    await phone.wait(60);
    await expect(page.getByTestId('ate-pick')).toHaveCount(0);
    expect(await mealsOf(userId)).toEqual([]);
    expect(await stored(phone)).toBeNull();
    // On the day itself it can.
    await phone.waitUntil(at(WEDNESDAY, '12:30'));
    await page.getByTestId('did-you-eat').click();
    await expect(page.getByTestId('ate-pick')).toBeInViewport();
  });
});
