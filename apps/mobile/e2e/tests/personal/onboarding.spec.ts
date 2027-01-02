/** The first run (D063, D069, D071, D075): welcome, area, pins, nudge, first pick. */

import { DISH, onboard, pickInFront } from '../../support/app';
import { expect, test, AREA_LIST, AREAS, DATA, dishId, eventsOf, settingsOf, stored, withData } from '../../support/personal';
import type { Phone } from '../../support/phone';

const toArea = async (phone: Phone) => {
  await phone.open();
  await phone.page.getByTestId('welcome-start').click();
  await expect(phone.page.getByTestId('area-step')).toBeVisible();
};
const toPins = async (phone: Phone, area = 'san-mateo-downtown') => {
  await toArea(phone);
  await phone.page.getByTestId('area-pick').click();
  await phone.page.getByTestId(`area-${area}`).click();
  await expect(phone.page.getByTestId('pin-sheet')).toBeVisible();
};
const toNudge = async (phone: Phone) => {
  await toPins(phone);
  await phone.page.getByTestId('pins-skip').click();
  await expect(phone.page.getByTestId('nudge-sheet')).toBeVisible();
};

test('the welcome leads to the question where lunch is', async ({ phone }) => {
  await phone.open();
  await expect(phone.page.getByTestId('welcome-title')).toContainText('A map of');
  expect(await eventsOf(phone)).toEqual([]);
  await phone.page.getByTestId('welcome-start').click();
  await expect(phone.page.getByTestId('area-title')).toHaveText('Where’s lunch?');
  await expect(phone.page.getByLabel('Step 1 of 4')).toBeVisible();
});

test('an area picked by hand: only areas with dishes are listed, and the pick comes from the one chosen', async ({ phone }) => {
  const { page } = phone;
  await toArea(phone);
  await page.getByTestId('area-pick').click();
  await expect(page.getByTestId('area-daly-city')).toBeVisible();
  const ids = await page.locator('[data-testid^="area-"][role="button"]').evaluateAll((all) => all.map((e) => e.getAttribute('data-testid')));
  expect(ids.filter((id) => !['area-pick', 'area-locate'].includes(id ?? '')).sort()).toEqual(AREAS.map((a) => `area-${a}`).sort());
  await expect(page.getByText('Other Bay Area towns are listed once Nosh has dishes there.')).toBeVisible();
  await expect(page.getByTestId('area-search')).toHaveCount(0); // 12 areas or fewer
  await page.getByTestId('area-daly-city').click();
  await page.getByTestId('pins-skip').click();
  await page.getByTestId('nudge-no').click();
  const { place } = await pickInFront(phone);
  expect(DATA.restaurants.find((r) => r.name === place)?.area).toBe('daly-city');
  expect((await settingsOf(phone)).area).toEqual({ id: 'daly-city', follow: false });
});

test('a long list of areas can be searched, without regard to case, accents and punctuation', async ({ phone }) => {
  const { page } = phone;
  const made = AREA_LIST.map((a) => a.id).filter((id) => !(AREAS as readonly string[]).includes(id)).slice(0, 12);
  await withData(phone, (data) => {
    for (const id of made) data.restaurants.push({ ...data.restaurants[0], name: `Invented in ${id}`, area: id });
  });
  await toArea(phone);
  await page.getByTestId('area-pick').click();
  await expect(page.getByText('Your area', { exact: true })).toBeVisible();
  await phone.shot('area-list-long');
  await page.getByTestId('area-search').fill('  BÚRLINGAME  and, ');
  await expect(page.getByTestId('area-burlingame-millbrae')).toBeVisible();
  await expect(page.getByTestId(`area-${made[0]}`)).toHaveCount(0);
  await page.getByTestId('area-search').fill('colma');
  await expect(page.getByTestId('area-daly-city')).toBeVisible();
  await page.getByTestId('area-search').fill('hillsborough'); // neither the name nor the heading says it
  await expect(page.getByTestId('area-san-mateo')).toContainText('Hillsborough');
  await phone.shot('area-search-city');
  await page.getByTestId('area-search').fill('Atlantis');
  await expect(page.getByTestId('area-none')).toBeVisible();
  await phone.shot('area-search-none');
  await page.getByTestId('area-search').fill('');
  await page.getByTestId(`area-${made[0]}`).click();
  await expect(page.getByTestId('pin-sheet')).toBeVisible();
  expect((await settingsOf(phone)).area.id).toBe(made[0]);
});

test('an area that the data does not call ready cannot be picked', async ({ phone }) => {
  const { page } = phone;
  await withData(phone, (data) => {
    data.ready = ['san-mateo-downtown', 'burlingame-millbrae'];
  });
  await toArea(phone);
  await page.getByTestId('area-pick').click();
  await expect(page.getByTestId('area-burlingame-millbrae')).toBeVisible();
  await expect(page.getByTestId('area-san-mateo')).toHaveCount(0);
  await expect(page.getByTestId('area-daly-city')).toHaveCount(0);
});

test('location refused: an alert says so, and an area can still be picked by hand', async ({ phone }) => {
  const { page } = phone;
  await toArea(phone);
  await page.getByTestId('area-locate').click();
  const alert = await phone.answerAlert('Location is off for Nosh', 'Not now');
  expect(alert.message).toContain('pick your area here');
  await expect(page.getByTestId('area-title')).toHaveText('Where’s lunch?');
  await page.getByTestId('area-pick').click();
  await page.getByTestId('area-san-mateo').click();
  await expect(page.getByTestId('pin-sheet')).toBeVisible();
  expect((await settingsOf(phone)).area).toEqual({ id: 'san-mateo', follow: false });
});

test.describe('location allowed', () => {
  test.use({ permissions: ['geolocation'] });
  const at = (phone: Phone, latitude: number, longitude: number, accuracy = 20) => phone.page.context().setGeolocation({ latitude, longitude, accuracy });

  test('but no position: an alert, and nothing is chosen', async ({ phone }) => {
    await toArea(phone);
    await phone.page.context().setGeolocation(null);
    await phone.page.getByTestId('area-locate').click();
    await phone.wait(13); // the app gives up after twelve seconds
    await phone.answerAlert('Could not find where you are');
    await expect(phone.page.getByTestId('area-title')).toHaveText('Where’s lunch?');
    expect((await settingsOf(phone))?.area.follow ?? false).toBe(false);
  });

  test('but only roughly: the app asks for Precise Location', async ({ phone }) => {
    await at(phone, 37.5656, -122.3261, 5000);
    await toArea(phone);
    await phone.page.getByTestId('area-locate').click();
    expect((await phone.answerAlert('Nosh only sees roughly where you are')).message).toContain('Precise Location');
    await expect(phone.page.getByTestId('area-title')).toHaveText('Where’s lunch?');
  });

  test('somewhere without dishes: it says so, and names the area that picks come from', async ({ phone }) => {
    const { page } = phone;
    await at(phone, 37.8044, -122.2712); // Oakland
    await toArea(phone);
    await page.getByTestId('area-locate').click();
    await expect(page.getByTestId('area-title')).toHaveText('Not there yet');
    await expect(page.getByTestId('area-step')).toContainText(/Nosh has no dishes in .+\. For now, picks come from Downtown San Mateo\./);
    await phone.shot('onboarding-area-elsewhere');
    await page.getByTestId('area-continue').click();
    await expect(page.getByTestId('pin-sheet')).toBeVisible();
  });

  test('outside the Bay Area altogether: the same, without naming a place', async ({ phone }) => {
    await at(phone, 40.7128, -74.006);
    await toArea(phone);
    await phone.page.getByTestId('area-locate').click();
    await expect(phone.page.getByTestId('area-step')).toContainText('Nosh has no dishes where you are. For now, picks come from Downtown San Mateo.');
  });
});

test('pins: at least one to continue, no upper limit, and a tap takes one out again', async ({ phone }) => {
  const { page } = phone;
  await toPins(phone);
  await expect(page.getByTestId('pins-continue')).toBeDisabled();
  await page.getByTestId(`dish-${DISH.padThai}`).click();
  await expect(page.getByTestId('pins-continue')).toContainText('Continue with 1');
  await expect(page.getByTestId('pins-cheer')).toHaveText('Two more will make your first pick sharper');
  await page.getByTestId(`dish-${DISH.padThai}`).click();
  await expect(page.getByTestId('pins-continue')).toBeDisabled();
  await expect(page.getByTestId('pins-skip')).toBeVisible();
  const ids = await page.locator('[data-testid^="dish-"]').evaluateAll((all) => all.slice(0, 8).map((e) => e.getAttribute('data-testid') as string));
  expect(ids).toHaveLength(8);
  for (const id of ids) await page.getByTestId(id).click();
  await expect(page.getByTestId('pins-continue')).toContainText('Continue with 8');
  await phone.shot('onboarding-eight-pins');
  await page.getByTestId('pins-continue').click();
  await page.getByTestId('nudge-no').click();
  await pickInFront(phone);
  expect((await settingsOf(phone)).seeds).toEqual(ids.map((id) => Number(id.slice(5))));
});

test('another dish can be found by name, pinned and unpinned; an unknown name says so', async ({ phone }) => {
  const { page } = phone;
  await toPins(phone);
  await page.getByTestId('find-dish').click();
  await expect(page.getByTestId('search-input')).toBeFocused();
  await expect(page.getByTestId('search')).toContainText('Dishes served in Downtown San Mateo');
  await phone.shot('onboarding-search');
  await page.getByTestId('search-input').fill('pho');
  await expect(page.getByTestId('search')).toContainText('2 matches');
  await page.getByTestId('search-input').fill('zzz');
  await expect(page.getByTestId('search')).toContainText('No “zzz” around here yet');
  await phone.shot('onboarding-search-none');
  await page.getByTestId('search-input').fill('LARB');
  await page.getByTestId(`hit-${dishId('Larb')}`).click();
  await expect(page.getByTestId('search')).toHaveCount(0); // back on the map, to see the new pin
  await expect(page.getByTestId('pins-continue')).toContainText('Continue with 1');
  await page.getByTestId('find-dish').click();
  await page.getByTestId('search-input').fill('larb');
  await expect(page.getByTestId(`hit-${dishId('Larb')}`)).toHaveAccessibleName('Unpin Larb, Thailand');
  await page.getByTestId(`hit-${dishId('Larb')}`).click();
  await expect(page.getByTestId('search')).toBeVisible(); // taking one out does not close it
  await page.getByTestId('search-done').click();
  await expect(page.getByTestId('pins-continue')).toBeDisabled();
});

test('only dishes served in the chosen area are offered for pinning', async ({ phone }) => {
  const { page } = phone;
  await toPins(phone, 'daly-city');
  const served = DATA.restaurants.filter((r) => r.area === 'daly-city').flatMap((r) => r.offers.map((o) => `dish-${o.d}`));
  const offered = await page.locator('[data-testid^="dish-"]').evaluateAll((all) => all.map((e) => e.getAttribute('data-testid') as string));
  expect(offered.sort()).toEqual([...new Set(served)].sort());
});

test('a town on the small map pins its dish too', async ({ phone }) => {
  const { page } = phone;
  await toPins(phone);
  const town = page.getByRole('button', { name: 'Pad thai, tap to pin' });
  await town.click();
  await expect(page.getByTestId('pins-continue')).toContainText('Continue with 1');
  await page.getByRole('button', { name: /^Pad thai, pinned/ }).click();
  await expect(page.getByTestId('pins-continue')).toBeDisabled();
});

test('the nudge starts at 11:45, moves by 15 minutes, and goes round midnight', async ({ phone }) => {
  const { page } = phone;
  await toNudge(phone);
  const time = page.getByTestId('nudge-time');
  await expect(time).toHaveText('11:45 AM');
  await page.getByTestId('nudge-earlier').click();
  await expect(time).toHaveText('11:30 AM');
  for (let i = 0; i < 3; i += 1) await page.getByTestId('nudge-later').click();
  await expect(time).toHaveText('12:15 PM');
  for (let i = 0; i < 49; i += 1) await page.getByTestId('nudge-earlier').click();
  await expect(time).toHaveText('12:00 AM');
  await page.getByTestId('nudge-earlier').click();
  await expect(time).toHaveText('11:45 PM');
  await page.getByTestId('nudge-later').click();
  await expect(time).toHaveText('12:00 AM');
});

test('"Not now" keeps the usual time and leaves the nudge off, and iOS is not asked', async ({ phone }) => {
  const { page } = phone;
  await toNudge(phone);
  await page.getByTestId('nudge-later').click();
  await page.getByTestId('nudge-no').click();
  await pickInFront(phone);
  expect((await settingsOf(phone)).reminder).toEqual({ enabled: false, hour: 11, minute: 45 });
  expect(await stored(phone)).not.toHaveProperty(['e2e.notifications.permission']);
  expect(await phone.notifications()).toEqual([]);
});

test('"Yes, remind me" saves the time chosen', async ({ phone }) => {
  await toNudge(phone);
  await phone.page.getByTestId('nudge-later').click();
  await phone.page.getByTestId('nudge-yes').click();
  await pickInFront(phone);
  expect((await settingsOf(phone)).reminder).toEqual({ enabled: true, hour: 12, minute: 0 });
  await expect.poll(async () => (await phone.notifications())[0]?.when).toBe('2027-03-09 12:00');
});

test('the back arrow goes one step back each time and keeps the pins', async ({ phone }) => {
  const { page } = phone;
  await toPins(phone);
  await page.getByTestId(`dish-${DISH.tonkotsu}`).click();
  await page.getByTestId('pins-continue').click();
  await expect(page.getByLabel('Step 3 of 4')).toBeVisible();
  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('pins-continue')).toContainText('Continue with 1');
  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('area-step')).toBeVisible();
  await page.getByTestId('onboarding-back').click();
  await expect(page.getByTestId('welcome-title')).toBeVisible();
});

test('closed halfway, the app starts onboarding again and nothing was chosen', async ({ phone }) => {
  const { page } = phone;
  await toPins(phone);
  await page.getByTestId(`dish-${DISH.padThai}`).click();
  await page.getByTestId('pins-continue').click();
  await phone.open();
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  const saved = await settingsOf(phone);
  expect(saved.onboarded).toBe(false);
  expect(saved.seeds).toEqual([]);
  await onboard(phone);
  await pickInFront(phone);
});

test('finished once, onboarding does not come back, and the first pick is face up', async ({ phone }) => {
  const { page } = phone;
  await phone.open();
  await onboard(phone);
  await expect(page.getByTestId('turn-over')).toHaveCount(0);
  const first = await pickInFront(phone);
  for (let i = 0; i < 2; i += 1) {
    await phone.open();
    expect(await pickInFront(phone)).toEqual(first);
    await expect(page.getByTestId('onboarding')).toHaveCount(0);
  }
  await expect(page.getByTestId('today-words')).toBeInViewport();
});

test('two quick taps on the last button finish once', async ({ phone }) => {
  await toNudge(phone);
  await phone.page.getByTestId('nudge-yes').dblclick();
  await pickInFront(phone);
  expect(await phone.alerts()).toEqual([]);
  await expect(phone.page.getByTestId('home')).toHaveCount(1);
});
