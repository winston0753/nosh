/** The Map tab (D065, D073): the day's towns, today's picks on them, and what a tap opens. */

import type { Page } from '@playwright/test';
import { answerLunch, go, pickInFront } from '../../support/app';
import { at, TUESDAY } from '../../support/clock';
import { another, DATA, dishId, expect, openSetUp, openTab, stored, test } from '../../support/personal';

const towns = (page: Page) => page.locator('[data-testid^="town-"][role="button"]');
const marked = (page: Page) => page.getByRole('button', { name: /, today’s pick$/ });
const names = (page: Page) => towns(page).evaluateAll((all) => all.map((e) => e.getAttribute('aria-label') as string));
/** The first number in the picks tile: "3 today's picks". */
const counted = async (page: Page) => Number(/^(\d+)/.exec((await page.getByLabel(/^\d+ today’s picks?$/).getAttribute('aria-label')) ?? '')?.[1]);

test('the map is drawn, and its words count the towns on it', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { loves: [31, 16] });
  await openTab(phone, 'Map');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(towns(page).first()).toBeVisible();
  const all = await names(page);
  const yours = all.filter((n) => n.endsWith(', yours') || /^(Pad thai|Tonkotsu ramen),/.test(n)).length;
  expect(yours).toBe(2);
  expect(all.length).toBeLessThanOrEqual(13);
  await expect(page.getByTestId('map-score')).toHaveText(`2 of these ${all.length} are yours`);
  await expect(page.getByTestId('map-card')).toContainText(`${all.length - yours} still in pencil.`);
  await expect(page.getByLabel(`${all.length - yours} not yet`)).toBeVisible();
  await expect(page.getByLabel('2 countries')).toBeVisible();
  await phone.shot('map-two-loved');
});

test('today’s first pick is always marked on the map', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { loves: [60] });
  const { dish } = await pickInFront(phone);
  await openTab(phone, 'Map');
  await expect(page.getByRole('button', { name: `${dish}, today’s pick` })).toBeVisible();
});

for (const loves of [[31, 16], [31]]) {
  test(`"today’s picks" counts the picks marked on the map (loves ${loves})`, async ({ phone }) => {
    const { page } = phone;
    // Expected: the number is that of the picks marked. Actual: always the size of today's three, also when two of them
    // share a spot and only one can be on the map (HomeScreen.tsx gives MapSheet the count; D065, default 2).
    test.fail(loves.length === 2);
    await openSetUp(phone, { loves });
    await pickInFront(phone);
    await openTab(phone, 'Map');
    await expect(marked(page).first()).toBeVisible();
    await phone.shot(`map-picks-counted-${loves.length}`);
    expect(await marked(page).count()).toBe(await counted(page));
  });
}

test('a tap on a town opens its dish, a second look closes it, and the pick leads to Today', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { dish } = await pickInFront(phone);
  await openTab(phone, 'Map');
  const pencil = (await names(page)).find((n) => n.endsWith(', still in pencil')) as string;
  const name = pencil.replace(', still in pencil', '');
  await page.getByRole('button', { name: pencil }).click();
  const card = page.getByTestId('town-card');
  await expect(card).toContainText(name);
  await expect(card).toContainText('New to you');
  await expect(page.getByTestId('see-today')).toHaveCount(0);
  await phone.shot('map-town');
  await page.getByTestId('close-town').click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: `${dish}, today’s pick` }).click();
  await expect(card).toContainText('Today’s pick');
  await phone.shot('map-town-pick');
  await page.getByTestId('see-today').click();
  await expect(page.getByTestId('today-words')).toBeInViewport();
  expect((await pickInFront(phone)).dish).toBe(dish);
});

test('every town opens the card of its own dish', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await openTab(phone, 'Map');
  await expect(towns(page).first()).toBeVisible();
  for (const label of await names(page)) {
    const name = label.slice(0, label.lastIndexOf(', '));
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(page.getByTestId('town-card').getByRole('heading')).toContainText(name);
  }
});

test('the name of a town on the map opens it too, and a tap beside the towns closes the card', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await openTab(phone, 'Map');
  const word = page.getByTestId(/^town-name-\d+$/).first();
  await expect(word).toBeVisible();
  const id = Number(((await word.getAttribute('data-testid')) as string).replace('town-name-', ''));
  await word.click();
  await expect(page.getByTestId('town-card')).toContainText(DATA.dishes[id].name);
  await page.getByTestId('map-blank').click({ position: { x: 4, y: 300 } });
  await expect(page.getByTestId('town-card')).toHaveCount(0);
});

test('while the pick is face down, the map does not give it away', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { reveal: true });
  await expect(page.getByTestId('turn-over')).toBeVisible();
  await openTab(phone, 'Map');
  await expect(towns(page).first()).toBeVisible();
  await expect(marked(page)).toHaveCount(0);
  await phone.shot('map-face-down');
});

test('within a day the towns stay: after a pass, a restart and Go', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await openTab(phone, 'Map');
  await expect(towns(page).first()).toBeVisible();
  const ids = async () => (await towns(page).evaluateAll((all) => all.map((e) => e.getAttribute('data-testid') as string))).sort();
  const before = await ids();
  await phone.open();
  await openTab(phone, 'Map');
  await expect.poll(ids).toEqual(before);
  await openTab(phone, 'Today');
  await go(phone);
  await openTab(phone, 'Map');
  await expect.poll(ids).toEqual(before);
});

test('the map turns over at 3 PM with Today, by at most three towns', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await openTab(phone, 'Map');
  await expect(towns(page).first()).toBeVisible();
  const set = async () => JSON.parse((await stored(phone))['nosh.personal.map.v1'] ?? '{}') as { dayKey: string; towns: number[] };
  await expect.poll(async () => (await set()).dayKey).toBe('2027-03-09#lunch');
  const before = (await set()).towns;
  await phone.waitUntil(at(TUESDAY, '15:00'));
  await expect.poll(async () => (await set()).dayKey).toBe('2027-03-10#lunch');
  const after = (await set()).towns;
  expect(after.filter((id) => !before.includes(id)).length).toBeLessThanOrEqual(3);
});

test('a dish eaten turns to color on the map', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await another(phone);
  const { dish } = await pickInFront(phone);
  await go(phone);
  await page.getByTestId('did-you-eat').click();
  await answerLunch(phone, 'ate-pick');
  await answerLunch(phone, 'enjoy-yes');
  await page.getByTestId('to-map').click();
  await expect(page.getByTestId('map-score')).toContainText(/^2 of these \d+ are yours$/);
  await page.getByTestId(`town-${dishId(dish)}`).click();
  await expect(page.getByTestId('town-card')).toContainText(dish);
  await phone.shot('map-after-lunch');
});
