/** Today: the pick, Another, Not today, Go and the ways to get the dish (D037, D050 to D055, D060, D062, D065). */

import { go, pickInFront } from '../../support/app';
import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import {
  expect, test, allPicks, another, DATA, dishId, eventsLike, eventsOf, offerOf, openSetUp, placeNamed, slide, stored, swipeUp, TODAY_WINDOW, windowOf, withData, type Data,
} from '../../support/personal';

const only = (...names: string[]) => (data: Data) => {
  data.restaurants = data.restaurants.filter((r) => names.includes(r.name));
};

test('the pick shows its dish and flag, restaurant, price, closing time and lunch time', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { dish, place } = await pickInFront(phone);
  const offer = offerOf(place, dish);
  const title = page.getByTestId('today-layer').getByTestId('title');
  await expect(title).toContainText('🇹🇭');
  await expect(title).toHaveAccessibleName('Pad thai, Thai');
  await expect(page.getByTestId('pick-info')).toContainText(place);
  await expect(page.getByTestId('pick-info')).toContainText(`$${offer.price}`);
  await expect(page.getByTestId('pick-info')).toContainText('till 9:00');
  await expect(page.getByTestId('pick-info')).not.toContainText('walk'); // no location, no distance (D070)
  await expect(page.getByTestId('lunch-time')).toContainText('Today, 11:30 AM');
});

test('details: what it is, the address, the hours and the restaurant’s own website', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { place } = await pickInFront(phone);
  await page.getByTestId('pick-info').click();
  await expect(page.getByLabel('address: 5 Pretend Pl')).toBeVisible();
  await expect(page.getByLabel('hours that day: 11:00 AM–9:00 PM')).toBeVisible();
  await expect(page.getByText('reviewed only some; check the menu before you go')).toBeVisible();
  await page.getByText('Restaurant website').click();
  await expect.poll(() => phone.opened).toEqual([placeNamed(place).website]);
});

test('three picks, three dishes, then the end of the three; seen again they are the same', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const three = await allPicks(phone);
  expect(new Set(three.map((p) => p.dish)).size).toBe(3);
  const layer = page.getByTestId('today-layer');
  await expect(layer.getByTestId('title')).toHaveText('That’s today’s three');
  await expect(layer).toContainText('doesn’t count against it');
  await phone.shot('today-third');
  await phone.open();
  await expect(layer.getByTestId('title')).toHaveText('That’s today’s three');
  await page.getByTestId('see-again').click();
  expect(await allPicks(phone)).toEqual(three);
  expect(await eventsLike(phone, { action: 'go' })).toEqual([]);
});

test('from the end of the three the lunch can be skipped', async ({ phone }) => {
  await openSetUp(phone);
  await allPicks(phone);
  await phone.page.getByTestId('deck-not-today').click();
  await expect(phone.page.getByTestId('today-layer')).toContainText('Lunch skipped');
});

test('"Swipe up for …" names the dish that the swipe brings', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const first = await pickInFront(phone);
  const named = (await page.getByTestId('another').getAttribute('aria-label'))?.replace('Another pick: ', '');
  await swipeUp(page);
  await expect(page.getByTestId('today-layer').getByTestId('title')).not.toContainText(first.dish);
  expect((await pickInFront(phone)).dish).toBe(named);
  expect(await eventsLike(phone, { action: 'another' })).toHaveLength(1);
});

test('a small swipe up changes nothing', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const first = await pickInFront(phone);
  await page.mouse.move(196, 420);
  await page.mouse.down();
  await page.mouse.move(196, 400, { steps: 4 });
  await phone.still();
  await page.mouse.up();
  await phone.still();
  expect(await pickInFront(phone)).toEqual(first);
  expect(await eventsOf(phone)).toEqual([]);
});

test('Another passes on the dish at every restaurant, not only at this one (D055)', async ({ phone }) => {
  await withData(phone, (data) => {
    const thai = data.restaurants.find((r) => r.name === 'Somewhere Thai (Invented)')!;
    const offer = thai.offers.find((o) => o.d === dishId('Pad thai'))!;
    for (const name of ['The Borrowed Bowl', 'Nowhere Noodle Co.', 'Taqueria Ficticia', 'Made-Up Curry House']) data.restaurants.find((r) => r.name === name)!.offers.push({ ...offer });
  });
  await openSetUp(phone);
  const three = await allPicks(phone);
  expect(three.filter((p) => p.dish === 'Pad thai').length).toBeLessThanOrEqual(1);
  expect(new Set(three.map((p) => p.dish)).size).toBe(3);
});

test('with only two dishes left, the last pass ends in plain words and a way back', async ({ phone }) => {
  const { page } = phone;
  await withData(phone, (data) => {
    only('Made-Up Curry House')(data);
    data.restaurants[0].offers.length = 2;
  });
  await openSetUp(phone);
  const two = await allPicks(phone);
  expect(two).toHaveLength(2);
  const layer = page.getByTestId('today-layer');
  await expect(layer.getByTestId('title')).toHaveText('Nothing open');
  await expect(layer).toContainText('or you’ve passed on every dish');
  await phone.shot('today-nothing-left');
  await page.getByTestId('reset-passes').click();
  expect(await pickInFront(phone)).toEqual(two[0]);
});

test('Not today: no more picks for this lunch, also after a restart, until Undo', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const pick = await pickInFront(phone);
  await page.getByTestId('not-today').click();
  await expect(page.getByTestId('today-layer')).toContainText('Lunch skipped');
  await expect(page.getByTestId('today-layer')).toContainText('Nothing is held against these dishes');
  await expect(page.getByTestId('go')).toHaveCount(0);
  await expect(page.getByTestId('another')).toHaveCount(0);
  await phone.shot('today-skipped');
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText('Lunch skipped');
  await page.getByTestId('undo-not-today').click();
  expect(await pickInFront(phone)).toEqual(pick);
  // And once more: the second time is an answer of its own.
  await page.getByTestId('not-today').click();
  await expect(page.getByTestId('undo-not-today')).toBeVisible();
  expect((await eventsOf(phone)).map((e) => e.action)).toEqual(['not_today', 'undo_not_today', 'not_today']);
});

test('the thumb slid to the end is a Go', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await slide(page, 1);
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.wait(6);
  await expect(page.getByTestId('tell-when')).toContainText('tell Nosh how it went');
  expect(await eventsLike(phone, { action: 'go' })).toHaveLength(1);
});

test('a slide that stops short springs back', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await slide(page, 0.3);
  await phone.wait(10); // longer than the five seconds after which a Go is saved
  await expect(page.getByTestId('go')).toBeInViewport();
  await expect(page.getByTestId('undo-go')).toHaveCount(0);
  expect(await eventsOf(phone)).toEqual([]);
});

test('five seconds to undo Go: nothing is saved before, and nothing else can be tapped', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const pick = await pickInFront(phone);
  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  for (const id of ['dine-in', 'takeout', 'delivery', 'did-you-eat']) await expect(page.getByTestId(id)).toBeDisabled();
  await phone.wait(3);
  expect(await eventsOf(phone)).toEqual([]);
  await page.getByTestId('undo-go').click();
  expect(await pickInFront(phone)).toEqual(pick);
  await phone.wait(10);
  expect(await eventsOf(phone)).toEqual([]);
  expect(await pickInFront(phone)).toEqual(pick);
});

test('closed before the five seconds are over, the slide was not a Go', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const pick = await pickInFront(phone);
  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.open();
  expect(await pickInFront(phone)).toEqual(pick);
  expect(await eventsOf(phone)).toEqual([]);
});

test('Go is final for the day, and a restart shows the same lunch', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await another(phone);
  const { dish, place } = await pickInFront(phone);
  await go(phone);
  for (let i = 0; i < 2; i += 1) {
    const layer = page.getByTestId('today-layer');
    await expect(layer.getByTestId('title')).toHaveText('On your way');
    await expect(layer).toContainText(`${dish} at ${place}`);
    for (const id of ['undo-go', 'go', 'another', 'not-today', 'lunch-time']) await expect(page.getByTestId(id)).toHaveCount(0);
    await swipeUp(page);
    await phone.still();
    await expect(layer).toContainText(`${dish} at ${place}`);
    if (i === 0) await phone.open();
  }
  const [event, ...more] = await eventsLike(phone, { action: 'go' });
  expect(more).toEqual([]);
  expect(event).toMatchObject({ windowKey: TODAY_WINDOW, dishId: dishId(dish), restaurant: place, pick: { dishName: dish, address: placeNamed(place).address, price: offerOf(place, dish).price } });
});

test('dine in opens directions in Apple Maps', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { place } = await pickInFront(phone);
  await go(phone);
  await page.getByTestId('dine-in').click();
  await expect.poll(() => phone.opened).toHaveLength(1);
  const url = new URL(phone.opened[0]);
  expect(url.origin).toBe('https://maps.apple.com');
  expect(url.searchParams.get('daddr')).toBe(`${placeNamed(place).address}, San Mateo, CA`);
  expect(await eventsLike(phone, { type: 'handoff', mode: 'dine_in' })).toHaveLength(1);
  await phone.shot('going-dine-in');
});

test('takeout opens the restaurant’s own website', async ({ phone }) => {
  await openSetUp(phone);
  const { place } = await pickInFront(phone);
  await go(phone);
  await phone.page.getByTestId('takeout').click();
  await expect.poll(() => phone.opened).toEqual([placeNamed(place).website]);
  expect(await eventsLike(phone, { type: 'handoff', mode: 'takeout' })).toHaveLength(1);
});

test('delivery offers three searches, and the one chosen is recorded', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { place } = await pickInFront(phone);
  await go(phone);
  const words = `${place} San Mateo`;
  const apps = [
    ['doordash', `https://www.doordash.com/search/store/${encodeURIComponent(words)}/`],
    ['ubereats', `https://www.ubereats.com/search?q=${encodeURIComponent(words)}`],
    ['grubhub', `https://www.grubhub.com/search?queryText=${encodeURIComponent(words)}`],
  ];
  for (const [i, [app, url]] of apps.entries()) {
    await page.getByTestId('delivery').click();
    await expect(page.getByText(`Opens a search for “${words}”`)).toBeVisible();
    if (i === 0) await phone.shot('going-delivery');
    await page.getByTestId(`delivery-${app}`).click();
    await expect.poll(() => phone.opened[i]).toBe(url);
  }
  expect((await eventsLike(phone, { type: 'handoff' })).map((e) => e.app)).toEqual(['doordash', 'ubereats', 'grubhub']);
});

test('without a website there is no takeout, and the app says why', async ({ phone }) => {
  const { page } = phone;
  await withData(phone, (data) => {
    for (const r of data.restaurants) r.website = null;
  });
  await openSetUp(phone);
  await go(phone);
  await expect(page.getByTestId('takeout')).toHaveCount(0);
  await expect(page.getByTestId('tell-when')).toContainText('No website on file for takeout.');
  await expect(page.getByTestId('delivery')).toBeEnabled();
});

test('the lunch time can be changed, and goes with the pick', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await page.getByTestId('lunch-time').click();
  await expect(page.getByText('Lunch today at')).toBeVisible();
  await expect(page.getByTestId('slot-675')).toHaveCount(0); // 11:15 has passed
  await expect(page.getByTestId('slot-690')).toBeVisible();
  await expect(page.getByTestId('slot-870')).toBeVisible(); // 2:30 is the last one
  await expect(page.getByTestId('slot-885')).toHaveCount(0);
  await phone.shot('lunch-time');
  await page.getByTestId('slot-780').click();
  await expect(page.getByTestId('lunch-time')).toContainText('Today, 1:00 PM');
  await go(phone);
  await expect(page.getByTestId('today-layer')).toContainText('1:00 PM');
});

test('a lunch time that has passed follows the clock', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await expect(page.getByTestId('lunch-time')).toContainText('11:30 AM');
  await phone.waitUntil(at(TUESDAY, '12:40'));
  await expect(page.getByTestId('lunch-time')).toContainText('Today, 12:45 PM');
  await page.getByTestId('lunch-time').click();
  await expect(page.getByTestId('slot-750')).toHaveCount(0);
  await expect(page.getByTestId('slot-765')).toBeVisible();
});

test('a place leaves Today half an hour before it closes, also one already on the screen', async ({ phone }) => {
  await withData(phone, only('The Imaginary Gyro', 'Made-Up Curry House')); // the first closes at 2 PM
  await openSetUp(phone, { loves: [dishId('Gyro'), dishId('Chicken shawarma wrap'), dishId('Shish tawook')] });
  expect((await pickInFront(phone)).place).toBe('The Imaginary Gyro');
  await phone.waitUntil(at(TUESDAY, '13:29'));
  expect((await pickInFront(phone)).place).toBe('The Imaginary Gyro');
  await phone.waitUntil(at(TUESDAY, '13:32'));
  await expect.poll(async () => (await pickInFront(phone)).place).toBe('Made-Up Curry House');
});

test('a place closed on this day, or open only for dinner, is not offered', async ({ phone }) => {
  await withData(phone, only('Dinner Only Fiction'));
  await openSetUp(phone);
  const layer = phone.page.getByTestId('today-layer');
  await expect(layer.getByTestId('title')).toHaveText('Nothing open');
  await expect(layer).toContainText('No restaurant in this area is open for lunch at 11:30 AM');
  await expect(phone.page.getByTestId('lunch-time')).toBeVisible();
  await expect(phone.page.getByTestId('go')).toHaveCount(0);
  await phone.shot('today-nothing-open');
});

test.describe('on a Monday', () => {
  test.use({ now: at('2027-03-08', '11:30') });
  test('a place closed on Mondays is not offered', async ({ phone }) => {
    await withData(phone, only('Unreal Seoul', 'Made-Up Curry House'));
    await openSetUp(phone, { loves: [dishId('Bibimbap')] });
    expect((await allPicks(phone)).map((p) => p.place)).not.toContain('Unreal Seoul');
  });
});

test.describe('on Christmas Eve', () => {
  test.use({ now: at('2027-12-24', '11:30') });
  test('the pick says that holiday hours may differ', async ({ phone }) => {
    await openSetUp(phone);
    await pickInFront(phone);
    await expect(phone.page.getByTestId('holiday-note')).toHaveText('Holiday hours may differ. Call first.');
    await phone.shot('today-holiday');
  });
});

test('at 3 PM Today turns to tomorrow’s lunch; the one before is offered for an answer', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const today = await pickInFront(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '14:58'));
  await expect(page.getByTestId('today-layer')).toContainText('On your way');
  await phone.waitUntil(at(TUESDAY, '15:00'));
  await expect(page.getByTestId('lunch-time')).toContainText('Tomorrow, 12:15 PM');
  await expect(page.getByTestId('pending-banner')).toHaveAccessibleName('Today: did you eat the pad thai?');
  const next = await pickInFront(phone);
  expect(next.dish).not.toBe(today.dish);
  await phone.shot('today-tomorrow');
  await go(phone);
  await expect(page.getByTestId('today-layer')).toContainText('Set for tomorrow');
  await phone.shot('going-tomorrow');
  expect((await eventsLike(phone, { action: 'go' })).map((e) => e.windowKey)).toEqual([TODAY_WINDOW, windowOf(WEDNESDAY)]);
});

test('a phone asleep through the five seconds still has its Go', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.waitUntil(at(TUESDAY, '15:30')); // after this lunch is over (D077)
  await expect(page.getByTestId('pending-banner')).toBeVisible();
  expect(await eventsLike(phone, { action: 'go' })).toHaveLength(1);
});

test('the pick can wait face down: it names nothing until it is turned over, once for each lunch', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { reveal: true });
  const layer = page.getByTestId('today-layer');
  await expect(layer).toContainText('Your pick is ready');
  await expect(layer).toContainText('One clue');
  const names = Object.values(DATA.dishes).map((d) => d.name).filter((n) => n !== 'Pad thai');
  const words = await layer.innerText();
  expect(names.filter((n) => words.includes(n))).toEqual([]);
  await expect(page.getByTestId('go')).toHaveCount(0);
  await phone.shot('today-face-down');
  await page.getByTestId('turn-over').click();
  const pick = await pickInFront(phone);
  await phone.open();
  expect(await pickInFront(phone)).toEqual(pick);
  await phone.waitUntil(at(TUESDAY, '15:01'));
  await expect(page.getByTestId('turn-over')).toBeVisible();
  expect(Object.keys(await stored(phone)).length).toBeGreaterThan(0);
});
