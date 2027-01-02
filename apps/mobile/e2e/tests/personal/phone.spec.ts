/** The stand-ins and helpers, each used once: examples to copy, and a check that they still tell the truth. */

import { at, TUESDAY } from '../../support/clock';
import { answerLunch, go, onboard, pickInFront, tab } from '../../support/app';
import { expect, test } from '../../support/test';

test('a refused notification permission shows an alert, and nothing is scheduled', async ({ phone }) => {
  await phone.open();
  await phone.answerNotificationsWith('denied');
  await onboard(phone, { nudge: true });
  const alert = await phone.answerAlert('Reminder is off');
  expect(alert.message).toContain('iOS Settings');
  await pickInFront(phone);
  expect(await phone.notifications()).toEqual([]);
});

test('the button pressed on an alert decides: Cancel keeps the data, Erase removes it', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await onboard(phone);
  await pickInFront(phone);
  await tab(page, 'You').click();
  await page.getByTestId('erase').click();
  await phone.answerAlert('Erase Nosh data on this phone', 'Cancel');
  await expect(page.getByTestId('loved-list')).toContainText('Pad thai');
  await page.getByTestId('erase').click();
  await phone.answerAlert('Erase Nosh data on this phone', 'Erase');
  await expect(page.getByTestId('welcome-title')).toBeVisible();
});

test('the question after lunch comes as a notification, and a tap opens it', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await onboard(phone, { nudge: true });
  await go(phone);
  const today = async () => (await phone.notifications()).filter((n) => n.when.startsWith(TUESDAY));
  await expect.poll(async () => (await today()).length).toBe(1);
  const [question] = await today();
  expect(question.when).toBe(`${TUESDAY} 12:30`); // an hour after lunch at 11:30
  await phone.waitUntil(at(TUESDAY, '12:31'));
  await phone.tapNotification(question.identifier);
  await expect(page.getByTestId('ate-pick')).toBeInViewport();
  await phone.shot('after-lunch-question');
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
  await phone.shot('after-lunch-enjoyed');
  await answerLunch(phone, 'enjoy-yes');
  await expect(page.getByTestId('payoff-title')).toBeInViewport();
  await phone.shot('after-lunch-done');
});

test.describe('with a location', () => {
  // Beside the invented Somewhere Thai, in downtown San Mateo.
  test.use({ geolocation: { latitude: 37.5656, longitude: -122.3261, accuracy: 20 }, permissions: ['geolocation'] });

  test('the area comes from the phone, and the pick says how far the walk is', async ({ phone }) => {
    const { page } = phone;
    await phone.open();
    await page.getByTestId('welcome-start').click();
    await page.getByTestId('area-locate').click();
    await expect(page.getByTestId('area-title')).toHaveText('Downtown San Mateo');
    await phone.shot('onboarding-area-found');
    await page.getByTestId('area-continue').click();
    await page.getByTestId('pins-skip').click();
    await page.getByTestId('nudge-no').click();
    await pickInFront(phone);
    await expect(page.getByTestId('pick-info')).toContainText('walk');
  });
});

test('a phone without Nosh starts at the welcome again', async ({ phone }) => {
  await phone.open();
  await onboard(phone);
  await pickInFront(phone);
  await phone.reinstall();
  await expect(phone.page.getByTestId('welcome-title')).toBeVisible();
});
