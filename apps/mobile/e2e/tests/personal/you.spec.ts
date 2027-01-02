/** The You tab (D065, D070, D071, D073, D077): what was eaten, and every setting. */

import { onboard, pickInFront } from '../../support/app';
import { at, TUESDAY } from '../../support/clock';
import { eventsLike, eventsOf, expect, middle, openSetUp, openTab, settingsOf, stored, test, withData, type PastLunch } from '../../support/personal';

const PAST: PastLunch[] = [
  { date: '2027-03-01', dish: 'Butter chicken', place: 'Made-Up Curry House', answer: 'ate_pick', enjoyed: true },
  { date: '2027-03-02', dish: 'Pho bo', place: 'Nowhere Noodle Co.', answer: 'ate_pick', enjoyed: false },
  { date: '2027-03-03', dish: 'Gyro', place: 'The Imaginary Gyro', answer: 'didnt_go' },
  { date: '2027-03-04', dish: 'Palak paneer', place: 'Made-Up Curry House', answer: 'ate_pick', enjoyed: null },
  { date: '2027-03-05', dish: 'Burrito', place: 'Taqueria Ficticia', answer: 'ate_pick', enjoyed: true },
];

test('before the first lunch', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { loves: [] });
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('No lunches yet');
  await expect(page.getByTestId('see-journal')).toHaveCount(0);
  await expect(page.getByText('None yet; picks lean on what is popular.')).toBeVisible();
});

test('the counts: every dish eaten or loved once, its countries, and the restaurants', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: PAST });
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('4 lunches so far');
  // Pad thai (pinned), butter chicken, pho bo, palak paneer, burrito; Thailand, India, Vietnam, Mexico.
  await expect(page.getByTestId('you-counts')).toHaveText('5 dishes tried · 4 countries · 3 restaurants');
  const layer = page.getByTestId('you-layer');
  for (const row of ['Burrito', 'Taqueria Ficticia · Fri, Mar 5', 'Palak paneer', 'Pho bo']) await expect(layer).toContainText(row);
  await expect(layer).not.toContainText('Made-Up Curry House · Mon, Mar 1'); // the fourth one: in the journal
  await expect(page.getByTestId('loved-list')).toContainText('Burrito');
  await phone.shot('you-lunches');
});

test('the journal has every lunch eaten and each restaurant, and goes back to You', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: PAST });
  await openTab(phone, 'You');
  await page.getByTestId('see-journal').click();
  await expect(page.getByText('4 dishes logged · 4 new to you · 3 restaurants')).toBeVisible();
  await expect(page.getByText('Made-Up Curry House · Mon, Mar 1')).toBeVisible();
  await expect(page.getByText('2 visits')).toBeVisible();
  await expect(page.getByText('The Imaginary Gyro')).toHaveCount(0);
  await phone.shot('journal');
  await page.goBack();
  await expect(page.getByTestId('you-title')).toBeInViewport();
});

test('a dish enjoyed at lunch is taken off with a new event; the lunch stays in the journal', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: PAST });
  await openTab(phone, 'You');
  const list = page.getByTestId('loved-list');
  await expect(list.locator('[data-testid^="loved-"]')).toHaveCount(3); // pinned pad thai, butter chicken, burrito
  await expect(page.getByTestId('loved-60')).toContainText('Enjoyed at lunch');
  await expect(page.getByTestId('loved-31')).not.toContainText('Enjoyed at lunch');
  const before = await eventsOf(phone);
  await page.getByTestId('unlove-60').click();
  await expect(page.getByTestId('loved-60')).toHaveCount(0);
  const after = await eventsOf(phone);
  expect(after.slice(0, before.length)).toEqual(before);
  expect(after.slice(before.length)).toMatchObject([{ type: 'unlove', dishId: 60, windowKey: '2027-03-01#lunch' }]);
  await expect(page.getByTestId('you-counts')).toHaveText('5 dishes tried · 4 countries · 3 restaurants');
  await phone.open();
  await openTab(phone, 'You');
  await expect(page.getByTestId('loved-60')).toHaveCount(0);
  await expect(page.getByTestId('you-title')).toHaveText('4 lunches so far');
});

test('a pinned dish is unpinned in the list, without an event', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { loves: [31, 16] });
  await openTab(phone, 'You');
  await page.getByTestId('unlove-31').click();
  await expect(page.getByTestId('loved-31')).toHaveCount(0);
  await expect(page.getByTestId('loved-16')).toBeVisible();
  await expect.poll(async () => (await settingsOf(phone)).seeds).toEqual([16]);
  expect(await eventsLike(phone, { type: 'unlove' })).toEqual([]);
});

test('a double tap on a dish’s cross takes off that dish only', async ({ phone }) => {
  // Expected: one dish gone. Actual: the list closes up at once, so the second tap is on the cross of
  // the next dish, which goes too (the list in YouContent.tsx has no pause after a tap).
  test.fail();
  const { page } = phone;
  await openSetUp(phone, { loves: [31, 16, 60] });
  await openTab(phone, 'You');
  await page.getByTestId('unlove-31').scrollIntoViewIfNeeded();
  await phone.still();
  const cross = await middle(page.getByTestId('unlove-31'));
  await page.touchscreen.tap(cross.x, cross.y);
  await expect(page.getByTestId('loved-31')).toHaveCount(0);
  await page.touchscreen.tap(cross.x, cross.y); // the clock of the app has hardly moved
  await page.getByTestId('loved-list').scrollIntoViewIfNeeded();
  await phone.shot('fault-double-tap-unlove');
  await expect.poll(async () => (await settingsOf(phone)).seeds, { timeout: 3000 }).toEqual([16, 60]);
});

test('"Change pinned dishes": Done saves, the back arrow does not, and none at all is fine', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await openTab(phone, 'You');
  await page.getByText('Change pinned dishes').click();
  await expect(page.getByText('Tap the dishes you love')).toBeVisible();
  await phone.shot('change-pins');
  await page.getByTestId('dish-16').click();
  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  expect((await settingsOf(phone)).seeds).toEqual([31]);
  await page.getByText('Change pinned dishes').click();
  await page.getByTestId('dish-31').click();
  await expect(page.getByTestId('pins-cheer')).toHaveText('With no pins, picks lean on what’s popular');
  await page.getByTestId('pins-done').click();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await expect(page.getByTestId('loved-list')).toHaveCount(0);
  expect((await settingsOf(phone)).seeds).toEqual([]);
});

test('"Turn over the pick at lunch" is a setting that stays', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { reveal: false });
  await pickInFront(phone);
  await openTab(phone, 'You');
  await page.getByRole('switch', { name: 'Turn over the pick at lunch' }).click();
  await expect.poll(async () => (await settingsOf(phone)).revealPick).toBe(true);
  await phone.open();
  await expect(page.getByTestId('turn-over')).toBeVisible();
});

test('the credit for OpenStreetMap names the license, and its address opens', async ({ phone }) => {
  const { page } = phone;
  // The line that prototypes/lunch-pick/add_areas.py writes into the data.
  const line = 'Some opening hours © OpenStreetMap contributors, available under the Open Database License: openstreetmap.org/copyright';
  await withData(phone, (data) => {
    data.credits = ['Invented data for tests.', line];
  });
  await openSetUp(phone);
  await openTab(phone, 'You');
  const credit = page.getByRole('link', { name: line });
  await credit.scrollIntoViewIfNeeded();
  await expect(credit).toHaveText(line);
  await phone.shot('you-about');
  await credit.click();
  await expect.poll(() => phone.opened).toEqual(['https://openstreetmap.org/copyright']);
});

test('without an address for the privacy policy there is no link to it', async ({ phone }) => {
  await openSetUp(phone);
  await openTab(phone, 'You');
  await expect(phone.page.getByText('Everything you do in Nosh stays on this phone; there is no account and no server.')).toBeVisible();
  await expect(phone.page.getByText(/privacy policy/i)).toHaveCount(0);
});

test('Erase is red, and its question says what goes', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: PAST });
  await openTab(phone, 'You');
  await page.getByTestId('erase').scrollIntoViewIfNeeded();
  const [r, g, b] = await page.getByTestId('erase').locator('div').last().evaluate((e) => (getComputedStyle(e).color.match(/\d+/g) as string[]).map(Number));
  expect(r).toBeGreaterThan(2 * Math.max(g, b));
  await phone.shot('you-erase');
  const before = await stored(phone);
  await page.getByTestId('erase').click();
  const alert = await phone.answerAlert('Erase Nosh data on this phone', 'Cancel');
  expect(alert.message).toBe('This removes your dishes, journal and settings from this phone. It cannot be undone.');
  expect(alert.buttons).toEqual([{ text: 'Cancel', style: 'cancel' }, { text: 'Erase', style: 'destructive' }]);
  await phone.wait(3);
  expect(await stored(phone)).toEqual(before);
});

test('Erase removes everything, and the app starts as new', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: PAST, nudge: '11:45', area: 'burlingame-millbrae', limits: { food: ['pork'], price: 20 } });
  await pickInFront(phone);
  await expect.poll(async () => (await phone.notifications()).length).toBe(5);
  await openTab(phone, 'Map');
  await openTab(phone, 'You');
  await page.getByTestId('erase').click();
  await phone.answerAlert('Erase Nosh data on this phone', 'Erase');
  await expect(page.getByTestId('welcome-title')).toBeInViewport();
  const left = async () => Object.keys(await stored(phone)).filter((k) => k.startsWith('nosh.'));
  await expect.poll(left).toEqual([]);
  expect(await phone.notifications()).toEqual([]);
  await phone.wait(5); // nothing that was still running writes it back
  await phone.still();
  expect(await left()).toEqual([]);
  expect(await phone.notifications()).toEqual([]);
  await phone.open();
  await onboard(phone, { loves: [16] });
  await pickInFront(phone);
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('No lunches yet');
  await expect(page.getByTestId('area-name')).toHaveText('Downtown San Mateo');
  expect((await settingsOf(phone)).limits).toEqual({ food: [], price: null });
});

test('Erase during the five seconds of Undo leaves no lunch behind', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { allowed: true });
  await pickInFront(phone);
  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await openTab(phone, 'You');
  await page.getByTestId('erase').click();
  await phone.answerAlert('Erase Nosh data on this phone', 'Erase');
  await expect(page.getByTestId('welcome-title')).toBeInViewport();
  await phone.wait(10);
  await phone.still();
  expect(Object.keys(await stored(phone)).filter((k) => k.startsWith('nosh.'))).toEqual([]);
  expect(await phone.notifications()).toEqual([]);
});

test('settings on their own screen are the same', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, {}, '/personal/settings');
  await expect(page.getByTestId('area-name')).toHaveText('Downtown San Mateo');
  await expect(page.getByTestId('price-limits')).toBeVisible();
  await phone.waitUntil(at(TUESDAY, '12:00'));
  await expect(page.getByTestId('erase')).toBeAttached();
});
