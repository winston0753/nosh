/** Damaged storage, quick fingers, the clock, and what the app must never do. */

import { answerLunch, go, onboard, pickInFront } from '../../support/app';
import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { another, eventsLike, eventsOf, expect, history, KEY, openSetUp, openTab, stored, test, windowOf } from '../../support/personal';

const DAMAGED = { 'cut off': '{"a":[1,2', nothing: '', null: 'null', 'a number': '7', 'a word': '"x"', 'an empty list': '[]', 'an empty object': '{}', 'other shapes': '{"towns":"x","picks":{"a":1},"seeds":{"b":2},"2027-03-09#lunch":{"c":3}}' };

for (const [what, text] of Object.entries(DAMAGED)) {
  test(`storage damaged, ${what}: the app opens and works`, async ({ phone }) => {
    const { page } = phone;
    await openSetUp(phone, { raw: Object.fromEntries([KEY.events, KEY.shown, KEY.announced, KEY.early, KEY.map].map((k) => [k, text])) });
    const pick = await pickInFront(phone);
    await openTab(phone, 'Map');
    await expect(page.locator('[data-testid^="town-"]').first()).toBeVisible();
    await openTab(phone, 'You');
    await openTab(phone, 'Today');
    await go(phone);
    await phone.open();
    await expect(page.getByTestId('today-layer')).toContainText(pick.dish);
  });

  test(`settings damaged, ${what}: the app starts at the welcome`, async ({ phone }) => {
    await openSetUp(phone, { raw: { [KEY.settings]: text } });
    await onboard(phone);
    await pickInFront(phone);
  });
}

test('a history with a broken entry between the good ones still opens', async ({ phone }) => {
  // Expected: the broken entry is passed over. Actual: an empty white page ("Cannot read properties of null (reading 'windowKey')"):
  // only the list as a whole is checked when it is read (src/personal/events.ts).
  test.fail();
  const good = history([{ date: '2027-03-08', dish: 'Pad kra pao', place: 'Somewhere Thai (Invented)', answer: 'ate_pick', enjoyed: true }]);
  await openSetUp(phone, { raw: { [KEY.events]: JSON.stringify([...good.slice(0, 1), null, ...good.slice(1)]) } });
  await phone.wait(3);
  await phone.shot('fault-broken-history');
  await expect(phone.page.getByTestId('pick-info')).toBeInViewport({ timeout: 4000 });
});

test('pinned dishes and a lunch that the data no longer has do not break a tab', async ({ phone }) => {
  const { page } = phone;
  const past = history([{ date: '2027-03-08', dish: 'Pad kra pao', place: 'Somewhere Thai (Invented)', answer: 'ate_pick', enjoyed: true }]);
  const gone = JSON.parse(JSON.stringify(past).replaceAll('"dishId":32', '"dishId":99998')) as unknown[];
  await openSetUp(phone, { loves: [99999, 31], area: 'no-such-area', raw: { [KEY.events]: JSON.stringify(gone) } });
  await pickInFront(phone);
  await openTab(phone, 'Map');
  await expect(page.locator('[data-testid^="town-"]').first()).toBeVisible();
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('1 lunch so far');
  await expect(page.getByTestId('loved-list')).toContainText('Pad kra pao');
  await page.getByTestId('unlove-99999').click();
  await expect(page.getByTestId('loved-99999')).toHaveCount(0);
});

test('quick double taps on Go record one Go', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-testid="go"]');
    for (let i = 0; i < 5; i += 1) bar?.click();
  });
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.wait(6);
  await expect(page.getByTestId('tell-when')).toContainText('tell Nosh how it went');
  expect((await eventsOf(phone)).map((e) => e.action)).toEqual(['go']);
});

test('quick taps on Another pass on one pick, not on several', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { dish } = await pickInFront(phone);
  const next = (await page.getByTestId('another').getAttribute('aria-label'))?.replace('Another pick: ', '');
  await page.evaluate(() => {
    for (let i = 0; i < 5; i += 1) document.querySelector<HTMLElement>('[data-testid="another"]')?.click();
  });
  await expect(page.getByTestId('today-layer').getByTestId('title')).not.toContainText(dish);
  expect((await pickInFront(phone)).dish).toBe(next);
  await phone.still();
  expect(await eventsLike(phone, { action: 'another' })).toHaveLength(1);
});

test('Another and Go at the same moment: one of the two, never both', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="another"]')?.click();
    document.querySelector<HTMLElement>('[data-testid="go"]')?.click();
  });
  await phone.wait(1);
  await expect.poll(async () => (await eventsLike(phone, { action: 'another' })).length).toBe(1);
  await expect(page.getByTestId('undo-go')).toHaveCount(0);
  await phone.wait(10);
  expect(await eventsLike(phone, { action: 'go' })).toEqual([]);
});

test('quick double taps on Dine in and on an answer are recorded once', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await go(phone);
  await page.getByTestId('dine-in').dblclick();
  await expect.poll(async () => (await eventsLike(phone, { type: 'handoff' })).length).toBe(1);
  await page.getByTestId('did-you-eat').click();
  await answerLunch(phone, 'ate-pick');
  await phone.wait(1);
  await page.getByTestId('enjoy-yes').dblclick();
  await expect(page.getByTestId('payoff-title')).toBeInViewport();
  expect(new Set((await eventsOf(phone)).map((e) => e.id)).size).toBe((await eventsOf(phone)).length);
  expect(await eventsLike(phone, { type: 'enjoy' })).toHaveLength(1);
});

test('left open over midnight, tomorrow’s pick becomes today’s and stays the same', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await phone.waitUntil(at(TUESDAY, '23:55'));
  await expect(page.getByTestId('lunch-time')).toContainText('Tomorrow, 12:15 PM');
  const pick = await pickInFront(phone);
  await phone.waitUntil(at(WEDNESDAY, '00:05'));
  await expect(page.getByTestId('lunch-time')).toContainText('Today, 12:15 PM');
  expect(await pickInFront(phone)).toEqual(pick);
  await go(phone);
  expect((await eventsOf(phone)).map((e) => e.windowKey)).toEqual([windowOf(WEDNESDAY)]);
});

test('asleep for three days, the app is on the right lunch again', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await phone.waitUntil(at('2027-03-12', '11:20'));
  await expect(page.getByTestId('lunch-time')).toContainText('Today');
  await go(phone);
  expect((await eventsOf(phone)).map((e) => e.windowKey)).toEqual(['2027-03-12#lunch']);
});

test('a reload on each tab and screen comes back without a fault', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: [{ date: '2027-03-08', dish: 'Pad kra pao', place: 'Somewhere Thai (Invented)', answer: 'ate_pick', enjoyed: true }] });
  const pick = await pickInFront(phone);
  for (const name of ['Map', 'You', 'Today'] as const) {
    await openTab(phone, name);
    await page.reload();
    expect(await pickInFront(phone)).toEqual(pick); // the app opens on Today
  }
  await openTab(phone, 'You');
  await page.getByTestId('see-journal').click();
  await expect(page.getByText('1 dish logged')).toBeVisible();
  await page.reload();
  await expect(page.getByText('1 dish logged')).toBeVisible();
  for (const route of ['/personal/history', '/personal/settings', '/personal', '/personal/confirm', '/personal/account', '/personal/map-test']) {
    await phone.open(route);
    await expect(page.getByTestId('home').or(page.getByText('1 dish logged')).or(page.getByTestId('area-name')).first()).toBeVisible();
  }
});

test('back and forward between the tabs’ own screens keep the app whole', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: [{ date: '2027-03-08', dish: 'Pad kra pao', place: 'Somewhere Thai (Invented)', answer: 'ate_pick', enjoyed: true }] });
  await openTab(phone, 'You');
  await page.getByTestId('see-journal').click();
  await expect(page.getByText('1 dish logged')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await page.goForward();
  await expect(page.getByText('1 dish logged')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await openTab(phone, 'Today');
  await pickInFront(phone);
});

test('without a server: no words about sending, and no request but for the app’s own files (PR 47)', async ({ phone }) => {
  const { page } = phone;
  const asked: string[] = [];
  page.on('request', (r) => asked.push(`${r.method()} ${r.url()}`));
  const seen: string[] = [];
  const look = async () => {
    seen.push(await page.locator('body').innerText());
  };
  await phone.open();
  await onboard(phone, { nudge: true });
  await pickInFront(phone);
  await look();
  await phone.goOffline();
  await another(phone);
  await go(phone);
  await look();
  await page.getByTestId('did-you-eat').click();
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
  await look();
  await answerLunch(phone, 'enjoy-yes');
  await expect(page.getByTestId('payoff-title')).toBeInViewport();
  await look();
  await page.getByTestId('to-today').click();
  await expect(page.getByTestId('logged')).toBeVisible();
  await look();
  await openTab(phone, 'You');
  await look();
  await page.getByTestId('see-journal').click();
  await expect(page.getByText('1 dish logged')).toBeVisible();
  await look();
  for (const words of seen) expect(words).not.toMatch(/Saved on this phone|Not sent yet|Sending/i);
  for (const request of asked) expect(request).toMatch(/^GET http:\/\/127\.0\.0\.1:8150\/(_expo\/|assets\/|canvaskit\.wasm|favicon|personal|$|\?)/);
  for (const request of asked) expect(request).not.toContain('/v1/');
  expect(Object.keys(await stored(phone)).filter((k) => !k.startsWith('nosh.personal.') && !k.startsWith('e2e.'))).toEqual([]);
});
