/**
 * An answer that is being sent at the moment the user leaves (D078). Signing out and erasing break the request off, and
 * src/server/api.ts, which repeats a failed request half a second and two seconds later, then repeats it no more. What
 * the app cannot do is call back a request that has already left the phone: the server may still get it, and the answer
 * stays on the phone and is sent once more at the next sign-in. Here the first try is held until the user has left; then
 * it either fails or reaches the server after all.
 */

import type { Page } from '@playwright/test';
import { answerLunch, go, pickInFront, signIn } from '../../support/app';
import { afterLunch, API_URL, begin, enjoy, makeAccount, mealsOf, openYou, rowsOf, signOut, stored, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

const ATE = /\/v1\/meals$/;
const ENJOYED = /\/v1\/meals\/[^/]+\/enjoyment$/;

interface Held {
  held: () => boolean;
  /** Answers 503 in the API's place. */
  fail: () => void;
  /** Lets it reach the API, whether or not the page still waits for it. Gives the API's status. */
  arrive: () => Promise<number>;
}

/** Holds the next answer of this kind. */
async function holdOne(page: Page, which: RegExp): Promise<Held> {
  let held: { url: string; headers: Record<string, string>; body: string } | null = null;
  let fail: () => void = () => undefined;
  const told = new Promise<void>((done) => (fail = done));
  await page.route(which, async (route) => {
    const request = route.request();
    if (held || request.method() !== 'POST') return route.fallback();
    held = { url: request.url(), headers: request.headers(), body: request.postData() ?? '' };
    await told;
    return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Not up yet.' });
  });
  return {
    held: () => held !== null,
    fail,
    // Sent from here, as it was: the page has given the request up, so the browser would not pass it on.
    arrive: async () => {
      if (!held) throw new Error('Nothing is held.');
      const { url, headers, body } = held;
      const { pathname } = new URL(url);
      const kept = Object.fromEntries(['authorization', 'content-type', 'x-e2e-now'].map((h) => [h, headers[h]]));
      return (await fetch(`${API_URL}${pathname}`, { method: 'POST', headers: kept, body })).status;
    },
  };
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
  return { userId, wire, ...one };
}

async function erase(phone: Phone): Promise<void> {
  await openYou(phone);
  await phone.page.getByTestId('erase-data').click();
  await phone.answerAlert('Erase my data', 'Erase');
  await expect(phone.page.getByTestId('dev-sign-in')).toBeVisible();
}

const brief = (sent: Wire['answers']) => sent.map((s) => [s.what, s.status]);

/** Does `then`, and gives any repeats (after 0.5 and 1.5 s) and later tries their time. Gives what was sent from then on. */
async function afterwards(phone: Phone, wire: Wire, then: () => unknown) {
  const before = wire.answers.length;
  await then();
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
  expect(brief(late)).toEqual([]);
  expect(await mealsOf(userId)).toEqual([]);
});

test('signed out between a failed try and its repeat: the repeat is not sent', async ({ phone }) => {
  const { page } = phone;
  const { userId, wire, fail } = await answering(phone, ATE);
  // The question is open already, so that pressing "Sign out" takes no time.
  await openYou(phone);
  await page.getByTestId('sign-out').click();
  await expect.poll(async () => (await phone.alerts()).map((a) => a.title)).toEqual(['Sign out?']);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000)); // the half second before the repeat does not pass
  fail();
  await expect.poll(() => brief(wire.answers)).toEqual([['ate', 503]]);
  await new Promise((done) => setTimeout(done, 200)); // the app reads the reply
  await phone.answerAlert('Sign out?', 'Sign out');
  await new Promise((done) => setTimeout(done, 200));
  await page.clock.resume();
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  expect(brief(await afterwards(phone, wire, () => undefined))).toEqual([]);
  expect(brief(wire.answers)).toEqual([['ate', 503]]);
  expect(await mealsOf(userId)).toEqual([]);
  expect((await stored(phone))?.[userId]).toHaveLength(1);
});

// A request that is broken off looks the same to the phone in both cases.
for (const [name, arrives, status] of [['never reached the server', false, 201], ['reached the server after all', true, 200]] as const) {
  test(`broken off by signing out, and it ${name}: kept without an alert, and sent once at the next sign-in`, async ({ phone }) => {
    const { page } = phone;
    const { userId, wire, fail, arrive } = await answering(phone, ATE);
    await signOut(phone);
    const late = await afterwards(phone, wire, async () => {
      if (arrives) expect(await arrive()).toBe(201);
      fail();
    });
    expect(brief(late)).toEqual([]);
    expect((await mealsOf(userId)).map((m) => [m.outcome, m.events])).toEqual(arrives ? [['ate_pick', []]] : []);
    expect((await stored(phone))?.[userId]).toEqual([
      expect.objectContaining({ answer: { outcome: 'ate_pick' }, meal: null, enjoyment: { enjoyed: true } }),
    ]);
    expect(await phone.alerts()).toHaveLength(1); // the question before signing out

    const before = wire.answers.length;
    await signIn(phone, userId);
    await expect.poll(() => stored(phone)).toBeNull();
    await phone.wait(700); // longer than any pause between tries
    await new Promise((done) => setTimeout(done, 500));
    const again = wire.answers.slice(before);
    expect(brief(again)).toEqual([['ate', status], ['enjoyed', 200]]);
    expect(new Set(again.map((s) => s.headers.authorization))).toEqual(new Set([`Bearer ${userId}`]));
    expect((await mealsOf(userId)).map((m) => [m.outcome, m.events.map((e) => e.enjoyed)])).toEqual([['ate_pick', [true]]]);
    await expect(page.getByTestId('kept-note')).toHaveCount(0);
    expect(await phone.alerts()).toHaveLength(1);
  });
}

test('the next account on the phone sends and shows nothing of it', async ({ phone }) => {
  const { page } = phone;
  const { userId: first, wire, fail } = await answering(phone, ATE);
  const second = await makeAccount();
  await signOut(phone);
  await signIn(phone, second);
  await pickInFront(phone);
  expect(brief(await afterwards(phone, wire, fail))).toEqual([]);
  expect(await mealsOf(first)).toEqual([]);
  expect(await mealsOf(second)).toEqual([]);
  expect(Object.keys((await stored(phone)) ?? {})).toEqual([first]);
  await openYou(phone);
  await expect(page.getByTestId('you-title')).toHaveText('No lunches yet');
  await expect(page.getByTestId('you-layer')).not.toContainText('Not sent yet');
  expect(await phone.alerts()).toHaveLength(1); // the question before signing out
  await signOut(phone);
  await signIn(phone, first);
  await expect.poll(async () => (await mealsOf(first)).map((m) => [m.outcome, m.events.at(-1)?.enjoyed])).toEqual([['ate_pick', true]]);
  await expect.poll(() => stored(phone)).toBeNull();
});

for (const [name, which] of [['"Did you eat it?"', ATE], ['"Did you enjoy it?"', ENJOYED]] as const) {
  test(`after "Erase my data", ${name} that was being sent is not sent again`, async ({ phone }) => {
    const { userId, wire, fail } = await answering(phone, which);
    await erase(phone);
    expect(brief(await afterwards(phone, wire, fail))).toEqual([]);
    expect(await rowsOf(userId)).toEqual({});
    expect(await stored(phone)).toBeNull();
    expect(await phone.alerts()).toHaveLength(1); // the question before erasing
  });

  test(`after "Erase my data", ${name} that reaches the server only then leaves nothing in the database`, async ({ phone }) => {
    const { userId, wire, fail, arrive } = await answering(phone, which);
    await erase(phone);
    expect(await rowsOf(userId)).toEqual({});
    const late = await afterwards(phone, wire, async () => {
      expect(await arrive()).toBe(404); // the pick is gone
      fail();
    });
    expect(brief(late)).toEqual([]);
    expect(await mealsOf(userId)).toEqual([]);
    expect(await rowsOf(userId)).toEqual({}); // no empty profile either
    expect(await stored(phone)).toBeNull();
    expect(await phone.alerts()).toHaveLength(1);
  });
}
