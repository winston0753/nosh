/**
 * An answer that is being sent at the moment the user leaves (D078). src/server/api.ts repeats a failed request by
 * itself half a second and two seconds later (`call`), and nothing tells it that the account has left: AnswerSender.stop()
 * and hold() only keep further tries from starting. Here the first try is held until the user has left, and then
 * fails, so the repeat falls after that moment every time.
 */

import type { Page } from '@playwright/test';
import { answerLunch, go, pickInFront, signIn } from '../../support/app';
import { afterLunch, begin, enjoy, makeAccount, mealsOf, openYou, rowsOf, signOut, stored, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

const ATE = /\/v1\/meals$/;
const ENJOYED = /\/v1\/meals\/[^/]+\/enjoyment$/;

/** Holds the next answer of this kind, and answers 503 in the API's place once it is let go. */
async function holdOne(page: Page, which: RegExp): Promise<{ held: () => boolean; fail: () => void }> {
  let held = false;
  let fail: () => void = () => undefined;
  const told = new Promise<void>((done) => (fail = done));
  await page.route(which, async (route) => {
    if (held || route.request().method() !== 'POST') return route.fallback();
    held = true;
    await told;
    return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Not up yet.' });
  });
  return { held: () => held, fail };
}

/** The first answer under way, and the app still waiting for its reply. */
async function answering(phone: Phone, which: RegExp) {
  const userId = await begin(phone);
  await go(phone);
  await afterLunch(phone);
  const wire = new Wire(phone.page);
  const one = await holdOne(phone.page, which);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await expect.poll(one.held).toBe(true);
  return { userId, wire, fail: one.fail };
}

async function erase(phone: Phone): Promise<void> {
  await openYou(phone);
  await phone.page.getByTestId('erase-data').click();
  await phone.answerAlert('Erase my data', 'Erase');
  await expect(phone.page.getByTestId('dev-sign-in')).toBeVisible();
}

/** Lets the held try fail, and gives the repeats (after 0.5 and 1.5 s) their time. Gives what was sent from then on. */
async function afterwards(phone: Phone, wire: Wire, fail: () => void) {
  const before = wire.answers.length;
  fail();
  await new Promise((done) => setTimeout(done, 1000));
  await phone.wait(5);
  await new Promise((done) => setTimeout(done, 1000));
  await phone.wait(60);
  await new Promise((done) => setTimeout(done, 500));
  return wire.answers.slice(before);
}

test('after signing out, nothing of that account is sent any more', async ({ phone }) => {
  const { userId, wire, fail } = await answering(phone, ATE);
  expect(await signOut(phone)).toContain('An answer has not been sent yet');
  const late = await afterwards(phone, wire, fail);
  const meals = await mealsOf(userId);
  console.log('Sent after signing out:', JSON.stringify(late.map((s) => [s.what, s.status, s.headers.authorization === `Bearer ${userId}` ? 'own sign-in' : 'another sign-in'])), `meals: ${meals.length}`);
  // Expected: nothing, and the answer waits on the phone for the next sign-in. Actual, with the developer sign-in: the
  // repeat goes out and is saved. NoshClient then has the token as fixed text. With Supabase it asks for the session
  // before every try, finds none of this account, and the repeat is not sent (AuthProvider.tsx).
  test.fail();
  expect(late).toEqual([]);
  expect(meals).toEqual([]);
});

test('whatever is sent late goes to the account that gave the answer, never to the next one', async ({ phone }) => {
  const { page } = phone;
  const { userId: first, wire, fail } = await answering(phone, ATE);
  const second = await makeAccount();
  await signOut(phone);
  await signIn(phone, second);
  await pickInFront(phone);
  const late = await afterwards(phone, wire, fail);
  for (const s of late) expect(s.headers.authorization).toBe(`Bearer ${first}`);
  expect(await mealsOf(second)).toEqual([]);
  expect((await stored(phone))?.[second]).toBeUndefined();
  await openYou(phone);
  await expect(page.getByTestId('you-title')).toHaveText('No lunches yet');
  await expect(page.getByTestId('you-layer')).not.toContainText('Not sent yet');
  expect(await phone.alerts()).toHaveLength(1); // the question before signing out
  // The first account has its answer once, whether it went out late or goes out now.
  await signOut(phone);
  await signIn(phone, first);
  await expect.poll(async () => (await mealsOf(first)).map((m) => [m.outcome, m.events.at(-1)?.enjoyed])).toEqual([['ate_pick', true]]);
  await expect.poll(() => stored(phone)).toBeNull();
});

for (const [name, which] of [['"Did you eat it?"', ATE], ['"Did you enjoy it?"', ENJOYED]] as const) {
  test(`after "Erase my data", ${name} that was being sent leaves nothing in the database`, async ({ phone }) => {
    const { userId, wire, fail } = await answering(phone, which);
    await erase(phone);
    expect(await rowsOf(userId)).toEqual({});
    const late = await afterwards(phone, wire, fail);
    for (const s of late) expect([s.headers.authorization, s.status]).toEqual([`Bearer ${userId}`, 404]);
    expect(await mealsOf(userId)).toEqual([]);
    expect(await rowsOf(userId)).toEqual({}); // no empty profile either
    expect(await stored(phone)).toBeNull();
    expect(await phone.alerts()).toHaveLength(1); // the question before erasing: no word of a refusal
  });

  test(`after "Erase my data", ${name} that was being sent is not sent again`, async ({ phone }) => {
    const { wire, fail } = await answering(phone, which);
    await erase(phone);
    const late = await afterwards(phone, wire, fail);
    console.log('Sent after erasing:', JSON.stringify(late.map((s) => [s.what, s.status])));
    // Expected: nothing. Actual, with the developer sign-in: one repeat, which the server answers with 404 because the
    // pick is gone (the test above). With Supabase, only in the moment between the erasing and the end of the session.
    test.fail();
    expect(late).toEqual([]);
  });
}
