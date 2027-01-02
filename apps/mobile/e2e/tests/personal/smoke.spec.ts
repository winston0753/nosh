import { DISH, go, onboard, pickInFront, tab } from '../../support/app';
import { expect, test } from '../../support/test';

test('a new phone: onboarding, a pick, another, Go, and the three tabs', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await onboard(phone, { loves: [DISH.padThai, DISH.tonkotsu], nudge: true, onStep: (step) => phone.shot(`onboarding-${step}`) });

  const first = await pickInFront(phone);
  await phone.shot('today');
  await page.getByTestId('pick-info').click();
  await expect(page.getByText('Restaurant website')).toBeVisible();
  await phone.shot('pick-details');
  await page.getByRole('button', { name: 'Close' }).last().click();

  await page.getByTestId('another').click();
  await expect.poll(async () => (await pickInFront(phone)).dish).not.toBe(first.dish);
  const second = await pickInFront(phone);
  await phone.shot('today-another');

  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.shot('going-undo');
  await page.getByTestId('undo-go').click();
  expect(await pickInFront(phone)).toEqual(second);

  await go(phone);
  await expect(page.getByTestId('today-layer')).toContainText(`${second.dish} at ${second.place}`);
  await phone.shot('going');
  await page.getByTestId('dine-in').click();
  await expect.poll(() => phone.opened).toHaveLength(1);
  expect(phone.opened[0]).toContain('https://maps.apple.com/?daddr=');

  await tab(page, 'Map').click();
  await expect(page.getByTestId('map-card')).toBeInViewport();
  await expect(page.locator('canvas')).toBeVisible();
  await phone.shot('map');

  await tab(page, 'You').click();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await expect(page.getByTestId('loved-list')).toContainText('Pad thai');
  await phone.shot('you');

  // Saved on the phone: the app starts again on the lunch that was chosen.
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText(`${second.dish} at ${second.place}`);
  expect(await phone.alerts()).toEqual([]);
  expect((await phone.notifications()).length).toBeGreaterThan(0);
});
