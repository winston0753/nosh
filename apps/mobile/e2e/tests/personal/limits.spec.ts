/** "Anything you don't eat?" and "Most a dish may cost" (D063, D064, D077): firm, everywhere, and never a way round. */

import { pickInFront } from '../../support/app';
import { allPicks, DATA, dishId, expect, expectChosen, FOOD_LIMITS, offerOf, openSetUp, openTab, settingsOf, test, withData } from '../../support/personal';
import type { Phone } from '../../support/phone';

const marks = (dish: string, place?: string) => [...(DATA.dishes[dishId(dish)].no ?? []), ...((place && offerOf(place, dish).no) || [])];

/** The dishes of the map's towns that the user has not tried. */
const toTry = async ({ page }: Phone) => {
  const names = await page.locator('[data-testid^="town-"][role="button"]').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label') ?? ''));
  return names.filter((n) => !n.endsWith(', yours')).map((n) => n.replace(/, (still in pencil|today’s pick)$/, ''));
};

for (const limit of FOOD_LIMITS) {
  test(`without ${limit}: not on Today, not on the map, not among the dishes to pin`, async ({ phone }) => {
    const { page } = phone;
    await openSetUp(phone, { loves: [], limits: { food: [limit] } });
    for (const { dish, place } of await allPicks(phone)) expect(marks(dish, place), dish).not.toContain(limit);
    await openTab(phone, 'Map');
    await expect(page.locator('[data-testid^="town-"][role="button"]').first()).toBeVisible();
    const towns = await toTry(phone);
    expect(towns.length).toBeGreaterThan(0);
    for (const dish of towns) expect(marks(dish), dish).not.toContain(limit);
    await openTab(phone, 'You');
    await page.getByText('Change pinned dishes').click();
    await expect(page.getByTestId('pin-sheet')).toBeVisible();
    const offered = await page.locator('[data-testid^="dish-"]').evaluateAll((all) => all.map((e) => Number((e.getAttribute('data-testid') as string).slice(5))));
    expect(offered.length).toBeGreaterThan(0);
    for (const id of offered) expect(DATA.dishes[id].no ?? [], DATA.dishes[id].name).not.toContain(limit);
  });
}

test('a limit chosen in You takes the pick on the screen away at once, and giving it up brings it back', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const before = await pickInFront(phone);
  expect(marks(before.dish)).toContain('shellfish');
  await openTab(phone, 'You');
  const shellfish = page.getByTestId('limit-shellfish');
  await expectChosen(shellfish, false);
  await shellfish.click();
  await expectChosen(shellfish, true);
  await phone.shot('you-food-limit');
  await openTab(phone, 'Today');
  await expect.poll(async () => marks((await pickInFront(phone)).dish)).not.toContain('shellfish');
  await phone.open();
  expect(marks((await pickInFront(phone)).dish)).not.toContain('shellfish');
  await openTab(phone, 'You');
  await expectChosen(shellfish, true);
  await shellfish.click();
  await expectChosen(shellfish, false);
  await openTab(phone, 'Today');
  await expect.poll(() => pickInFront(phone)).toEqual(before);
});

test('two quick taps on two limits keep both', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await openTab(phone, 'You');
  await page.getByTestId('limit-pork').scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    for (const id of ['limit-pork', 'limit-beef']) document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.click();
  });
  await expect.poll(async () => (await settingsOf(phone)).limits.food).toEqual(['pork', 'beef']);
  await expectChosen(page.getByTestId('limit-pork'), true);
  await expectChosen(page.getByTestId('limit-beef'), true);
});

for (const price of [15, 20, 25]) {
  test(`$${price} is firm: nothing dearer, and nothing without a price`, async ({ phone }) => {
    const { page } = phone;
    await openSetUp(phone, { loves: [dishId('Pav bhaji'), dishId('Lasagna'), dishId('Bulgogi')] }); // no price, $19.50, $22
    await openTab(phone, 'You');
    await page.getByTestId(`price-${price}`).click();
    await expectChosen(page.getByTestId(`price-${price}`), true);
    await openTab(phone, 'Today');
    for (const { dish, place } of await allPicks(phone)) {
      const listed = offerOf(place, dish).price;
      expect(listed, dish).not.toBeNull();
      expect(Number(listed), dish).toBeLessThanOrEqual(price);
    }
  });
}

test('when the limits leave nothing, Today names them and offers no way round', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { limits: { food: ['meat_and_fish', 'dairy'], price: 15 }, nudge: '11:45' });
  const layer = page.getByTestId('today-layer');
  await expect(layer.getByTestId('title')).toHaveText('Nothing fits today');
  await expect(layer).toContainText('no dish fits your limits: no meat or fish or dairy, and nothing over $15. Nosh keeps to them. You can change them under You.');
  for (const id of ['go', 'another', 'not-today', 'reset-passes']) await expect(page.getByTestId(id)).toHaveCount(0);
  await phone.shot('today-nothing-fits');
  await phone.wait(5);
  expect(await phone.notifications()).toEqual([]); // no reminder for such a lunch
  await openTab(phone, 'Map'); // and the map still opens
  await expect(page.getByTestId('map-card')).toBeInViewport();
  await phone.shot('map-nothing-fits');
  await openTab(phone, 'You');
  await page.getByTestId('limit-meat_and_fish').click();
  await page.getByTestId('limit-dairy').click();
  await openTab(phone, 'Today');
  await pickInFront(phone);
});

test('only Downtown’s vegetarian dishes are left for a vegetarian, and then the words say the rest was passed', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { limits: { food: ['meat_and_fish'] } });
  const all = await allPicks(phone);
  expect(all.map((p) => p.dish).sort()).toEqual(['Margherita pizza', 'Palak paneer', 'Pav bhaji']);
  await expect(page.getByTestId('see-again')).toBeVisible();
});

test('data without food marks: only the price can be chosen, and a limit chosen earlier says why there are no picks', async ({ phone }) => {
  const { page } = phone;
  await withData(phone, (data) => {
    delete data.limits;
  });
  await openSetUp(phone, { limits: { food: ['pork'] } });
  await expect(page.getByTestId('today-layer').getByTestId('title')).toHaveText('Nothing fits today');
  await openTab(phone, 'You');
  await expect(page.getByText('This build’s dishes aren’t marked for what you chose, so Nosh has no picks.')).toBeVisible();
  await expect(page.getByTestId('limit-beef')).toHaveCount(0);
  await page.getByTestId('limit-pork').click();
  await expect(page.getByTestId('food-limits')).toHaveCount(0);
  await expect(page.getByTestId('price-limits')).toBeVisible();
  await openTab(phone, 'Today');
  await pickInFront(phone);
});
