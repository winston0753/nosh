import { answerLimits, DISH, go, onboard, pickInFront, signIn, tab } from '../../support/app';
import { expect, test } from '../../support/test';

test('a new account: sign-in, onboarding, a pick from the API, and Go', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await expect(page.getByTestId('dev-sign-in')).toBeVisible();
  await phone.shot('sign-in');
  await signIn(phone);

  await onboard(phone, { loves: [DISH.padThai], onStep: (step) => phone.shot(`onboarding-${step}`) });
  await answerLimits(phone, { food: ['pork'], price: 2000, onStep: (step) => phone.shot(step) });

  const first = await pickInFront(phone);
  await phone.shot('today');

  const answered = page.waitForResponse((r) => r.url().endsWith('/responses'));
  await page.getByTestId('another').click();
  expect((await answered).status()).toBe(201);
  await expect.poll(async () => (await pickInFront(phone)).dish).not.toBe(first.dish);
  const second = await pickInFront(phone);
  await phone.shot('today-another');

  await go(phone);
  await expect(page.getByTestId('today-layer')).toContainText(`${second.dish} at ${second.place}`);
  await phone.shot('going');

  await tab(page, 'Map').click();
  await expect(page.getByTestId('map-card')).toBeInViewport();
  await phone.shot('map');
  await tab(page, 'You').click();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await expect(page.getByTestId('loved-list')).toContainText('Pad thai');
  await phone.shot('you');

  // The account has it, not only this phone.
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText(`${second.dish} at ${second.place}`);
  expect(await phone.alerts()).toEqual([]);
});
