/** Today with the server's picks (D037, D064, D067, D072, D074): one at a time, Another, Not today, Go, and the area. */

import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { DISH, go, pickInFront, tab } from '../../support/app';
import { ask, begin, changeArea, factsOf, makeAccount, openAs, openYou, passOnEverything, picksOf, sql, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

/** Passes on the pick in front, and waits for the next one. */
async function another(phone: Phone): Promise<void> {
  const before = await pickInFront(phone);
  await phone.page.getByTestId('another').click();
  await expect.poll(async () => (await pickInFront(phone)).dish).not.toBe(before.dish);
}

test('the card shows one dish at one restaurant, with its price and closing time, as the database has them', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const shown = await pickInFront(phone);
  const facts = await factsOf(userId);
  expect(facts).toHaveLength(1); // one at a time: no second one was made ready
  expect([facts[0].dish, facts[0].place]).toEqual([shown.dish, shown.place]);
  await expect(page.getByTestId('pick-info')).toContainText(`$${((facts[0].price_cents ?? 0) / 100).toFixed(2).replace('.00', '')}`);
  await expect(page.getByTestId('pick-info')).toContainText('till 9:00');
  await page.getByTestId('pick-info').click();
  await expect(page.getByText('5 Pretend Pl').first()).toBeVisible();
  await phone.shot('pick-info');
});

test('Another is final: three picks, none twice, no way back, also after a restart', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { loves: [DISH.padThai, DISH.tonkotsu] });
  const seen = [(await pickInFront(phone)).dish];
  for (let i = 0; i < 2; i += 1) {
    await another(phone);
    seen.push((await pickInFront(phone)).dish);
    await expect(page.getByTestId('see-again')).toHaveCount(0);
  }
  await expect(page.getByTestId('another')).toHaveAttribute('aria-label', 'Pass on this pick');
  // Neither a swipe down nor a restart brings an earlier one back.
  await page.mouse.move(200, 400);
  await page.mouse.down();
  await page.mouse.move(200, 650, { steps: 8 });
  await page.mouse.up();
  expect((await pickInFront(phone)).dish).toBe(seen[2]);
  await phone.open();
  expect((await pickInFront(phone)).dish).toBe(seen[2]);
  await page.getByTestId('another').click();
  const today = page.getByTestId('today-layer');
  await expect(today).toContainText('That’s today’s three');
  await expect(today.getByRole('button')).toHaveCount(0);
  await phone.shot('todays-three');
  await phone.open();
  await expect(today).toContainText('That’s today’s three');
  const picks = await picksOf(userId);
  expect(picks.map((p) => p.response)).toEqual(['another', 'another', 'another']);
  expect(new Set(seen).size).toBe(3);
  expect(new Set(picks.map((p) => p.dish_id)).size).toBe(3);
});

test('a double tap on Another passes on one pick only', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const before = await pickInFront(phone);
  await phone.slowApi({ path: '/responses', method: 'POST' }, 800);
  await page.getByTestId('another').dblclick();
  await expect.poll(async () => (await picksOf(userId)).length).toBe(2);
  await expect(page.getByTestId('passing')).toHaveCount(0);
  await phone.still();
  expect((await pickInFront(phone)).dish).not.toBe(before.dish);
  expect((await picksOf(userId)).map((p) => p.response)).toEqual(['another', null]);
});

test('Not today waits five seconds with Undo, which sends nothing', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const before = await pickInFront(phone);
  const wire = new Wire(page);
  await page.getByTestId('not-today').click();
  await expect(page.getByTestId('today-layer')).toContainText('Lunch skipped');
  await phone.wait(2);
  await page.getByTestId('undo-not-today').click();
  expect(await pickInFront(phone)).toEqual(before);
  await phone.wait(20);
  expect(await pickInFront(phone)).toEqual(before);
  expect(wire.of('POST', '/responses')).toEqual([]);
  expect((await picksOf(userId)).map((p) => [p.response, p.state])).toEqual([[null, 'active']]);
});

test('Not today is final after the five seconds, and counts nothing against the dish', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const before = await pickInFront(phone);
  await page.getByTestId('not-today').click();
  await expect(page.getByTestId('undo-not-today')).toBeVisible();
  await phone.shot('not-today-undo');
  await phone.wait(6);
  await expect(page.getByTestId('undo-not-today')).toHaveCount(0);
  await expect.poll(async () => (await picksOf(userId)).map((p) => [p.response, p.state])).toEqual([['not_today', 'skipped']]);
  await phone.open();
  await expect(page.getByTestId('today-layer')).toContainText('Lunch skipped');
  await expect(page.getByTestId('another')).toHaveCount(0);
  await phone.shot('not-today');
  await phone.waitUntil(at(TUESDAY, '15:05'));
  await page.getByTestId('turn-over').or(page.getByTestId('pick-info')).first().waitFor();
  expect((await picksOf(userId)).map((p) => p.window)).toEqual([`${TUESDAY}#lunch`, `${WEDNESDAY}#lunch`]);
  expect(before.dish).toBeTruthy();
});

test('an app that closes within the five seconds has sent no answer', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const before = await pickInFront(phone);
  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.open();
  expect(await pickInFront(phone)).toEqual(before);
  expect((await picksOf(userId))[0].response).toBeNull();
});

test('Go can be undone for five seconds, and is final after them', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const { dish, place } = await pickInFront(phone);
  const wire = new Wire(page);
  await page.getByTestId('go').click();
  await page.getByTestId('undo-go').click();
  await pickInFront(phone);
  await phone.wait(10);
  expect(wire.of('POST', '/responses')).toEqual([]);

  await go(phone);
  await expect.poll(async () => (await picksOf(userId)).map((p) => [p.response, p.state])).toEqual([['go', 'accepted']]);
  expect(wire.of('POST', '/responses')).toHaveLength(1);
  const today = page.getByTestId('today-layer');
  for (const step of ['restart', 'another area', 'a new limit']) {
    if (step === 'restart') await phone.open();
    if (step === 'another area') await changeArea(phone, 'san-mateo');
    if (step === 'a new limit') {
      await openYou(phone);
      await page.getByTestId('change-limits').click();
      await page.getByTestId('limit-shellfish').click();
      await page.getByTestId('limits-done').click();
      await expect(page.getByTestId('limits-now')).toHaveText('Shellfish');
    }
    await tab(page, 'Today').click();
    await expect(today, step).toContainText(`${dish} at ${place}`);
    for (const id of ['another', 'not-today', 'go', 'undo-go']) await expect(page.getByTestId(id), `${id} after ${step}`).toHaveCount(0);
  }
  expect((await picksOf(userId)).map((p) => [p.response, p.superseded_reason, p.area])).toEqual([['go', null, 'san-mateo-downtown']]);
});

test('a double tap on Go is one Go', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  const wire = new Wire(page);
  await page.getByTestId('go').dblclick();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.shot('go-undo');
  await phone.wait(6);
  await expect.poll(async () => (await picksOf(userId)).map((p) => p.response)).toEqual(['go']);
  expect(wire.of('POST', '/responses')).toHaveLength(1);
});

test('another area moves the lunch: the pick comes from there, and passed picks still count', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { area: 'burlingame-millbrae', loves: [DISH.padThai] });
  await another(phone);
  await changeArea(phone, 'san-mateo-downtown');
  await expect(page.getByTestId('area-name')).toHaveText('Downtown San Mateo');
  await tab(page, 'Today').click();
  await expect.poll(async () => (await picksOf(userId)).at(-1)?.area).toBe('san-mateo-downtown');
  await pickInFront(phone);
  await phone.shot('another-area');
  const wire = new Wire(page);
  while (await page.getByTestId('another').count()) {
    const n = (await picksOf(userId)).filter((p) => p.response).length;
    await page.getByTestId('another').click();
    await expect.poll(async () => (await picksOf(userId)).filter((p) => p.response).length).toBe(n + 1);
    await phone.still();
  }
  expect((await picksOf(userId)).filter((p) => p.response === 'another')).toHaveLength(3);
  expect(wire.of('POST', '/suggestion-sessions').every((s) => s.status === 200 || s.status === 201)).toBe(true);
  const sessions = await sql('SELECT id FROM suggestion_sessions WHERE user_id = $1::text::uuid', [userId]);
  expect(sessions).toHaveLength(1);
});

test('closed and too expensive places never come up, on a Monday, a Sunday and a Tuesday', async () => {
  const userId = await makeAccount({ price: 2500 });
  await passOnEverything(userId, ['2027-03-07', '2027-03-08', '2027-03-09', '2027-03-11', '2027-03-12']);
  const picks = await factsOf(userId);
  expect(picks.length).toBeGreaterThan(8);
  expect(picks.filter((p) => !p.open || p.place === 'Dinner Only Fiction' || p.price_cents === null || p.price_cents > 2500)).toEqual([]);
  expect(picks.filter((p) => p.window.startsWith('2027-03-08') && p.place === 'Unreal Seoul')).toEqual([]);
  expect(picks.filter((p) => p.window.startsWith('2027-03-07') && p.place === 'The Imaginary Gyro')).toEqual([]);
});

test('a pick face down shows neither its dish nor its restaurant until it is turned over', async ({ phone }) => {
  const { page } = phone;
  const userId = await makeAccount();
  await openAs(phone, userId, { settings: { revealPick: true } });
  await expect(page.getByTestId('turn-over')).toBeVisible();
  const [{ place }] = await factsOf(userId);
  await expect(page.getByTestId('today-layer')).not.toContainText(place);
  await expect(page.getByTestId('today-layer')).not.toContainText('Pad thai');
  await phone.shot('face-down');
  await page.getByTestId('turn-over').click();
  expect((await pickInFront(phone)).place).toBe(place);
  await phone.open();
  expect((await pickInFront(phone)).place).toBe(place); // once is enough
});

test('after 15:00 Today is about tomorrow’s lunch, and the pick of the night before is still there next day', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '15:05'));
  const tomorrow = await pickInFront(phone);
  await phone.shot('tomorrow');
  await phone.waitUntil(at(WEDNESDAY, '11:30'));
  expect(await pickInFront(phone)).toEqual(tomorrow);
  expect((await picksOf(userId)).map((p) => p.window)).toEqual([`${TUESDAY}#lunch`, `${WEDNESDAY}#lunch`]);
  expect(await ask<unknown[]>(userId, 'GET', '/v1/meals/pending', undefined, { now: at(WEDNESDAY, '11:30') })).toHaveLength(1);
  await expect(page.getByTestId('pending-banner')).toBeVisible();
});

test('the map shows today’s pick and opens a dish', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  await tab(page, 'Map').click();
  await expect(page.getByTestId('map-card')).toBeInViewport();
  await page.getByRole('button', { name: /today’s pick/ }).first().click();
  await expect(page.getByTestId('town-card')).toBeVisible();
  await expect(page.getByTestId('town-card')).toContainText('Pad thai');
  await phone.shot('map-dish');
  await page.getByTestId('close-town').click();
  await expect(page.getByTestId('town-card')).toHaveCount(0);
});
