/** The helpers for the connection and the API, each used once: examples to copy, and a check that they work. */

import { at, TUESDAY } from '../../support/clock';
import { answerLimits, answerLunch, go, onboard, pickInFront, signIn } from '../../support/app';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

async function newAccount(phone: Phone): Promise<string> {
  await phone.open();
  const userId = await signIn(phone);
  await onboard(phone);
  await answerLimits(phone);
  await pickInFront(phone);
  return userId;
}

test('without a connection an answer after lunch waits on the phone, and is sent once there is one', async ({ phone }) => {
  const { page } = phone;
  await newAccount(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '13:00'));
  await phone.goOffline();
  await page.getByTestId('did-you-eat').click();
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('kept-note')).toBeVisible();
  await phone.shot('after-lunch-offline');

  const sent = page.waitForResponse((r) => r.url().includes('/v1/meals') && r.request().method() === 'POST');
  await phone.goOnline();
  expect((await sent).status()).toBe(201);
  await expect(page.getByTestId('kept-note')).toBeHidden();
});

test('an error of the API shows as an alert, and the pick stays', async ({ phone }) => {
  const { page } = phone;
  await newAccount(phone);
  const before = await pickInFront(phone);
  await phone.failApi({ path: '/responses', method: 'POST' }, { status: 500 });
  await page.getByTestId('not-today').click();
  await phone.wait(6); // it waits out its undo before it is sent
  await phone.answerAlert(/./);
  expect(await pickInFront(phone)).toEqual(before);
});

test('while the API is slow the app says to wait', async ({ phone }) => {
  const { page } = phone;
  const userId = await newAccount(phone);
  await phone.reinstall();
  await phone.slowApi({ path: '/v1/me/onboarding', method: 'GET' }, 3000, 1);
  await signIn(phone, userId);
  await expect(page.getByTestId('wait')).toBeVisible();
  await expect(page.getByTestId('welcome-back')).toBeVisible();
});

test('the same account on another phone is welcomed back', async ({ phone }) => {
  const { page } = phone;
  const userId = await newAccount(phone);
  await phone.reinstall();
  await signIn(phone, userId);
  await expect(page.getByTestId('welcome-back')).toBeVisible();
  await phone.shot('welcome-back');
});
