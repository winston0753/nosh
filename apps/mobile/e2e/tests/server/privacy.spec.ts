/** The phone's position stays on the phone (D061, D069, D072, D074): not in a request, storage, a query key, the log or the database. */

import { answerLimits, answerLunch, DISH, go, onboard, pickInFront, signIn, tab } from '../../support/app';
import { afterLunch, begin, changeArea, enjoy, factsOf, openYou, picksOf, rowsOf, sql, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

/** Downtown San Mateo. No restaurant of the invented data has one of these numbers. */
const HERE = { latitude: 37.56593, longitude: -122.32391, accuracy: 10 };
const MARKS = ['37.5659', '37.566,', '122.3239', '122.324'];
/** Anything that looks like a coordinate near here, whatever its digits. */
const LIKE_A_POINT = /\b3[78]\.\d{2,}|\b12[12]\.\d{2,}|"?(lat|lng|lon|latitude|longitude|position|location|distance|km|meters)"?\s*[:=]/i;

test.use({ geolocation: HERE, permissions: ['geolocation'] });

/** The keys of every query and mutation that the page's QueryClient holds, found through React's own tree. */
const queryKeys = ({ page }: Phone) =>
  page.evaluate(() => {
    const rootElement = [...document.querySelectorAll('*')].find((e) => Object.keys(e).some((k) => k.startsWith('__reactContainer$')));
    const key = rootElement && Object.keys(rootElement).find((k) => k.startsWith('__reactContainer$'));
    interface Fiber { child: Fiber | null; sibling: Fiber | null; memoizedProps: { client?: { getQueryCache?: () => { getAll: () => { queryKey: unknown }[] } } } | null }
    const todo: (Fiber | null)[] = [key ? (rootElement as unknown as Record<string, Fiber>)[key] : null];
    while (todo.length) {
      const f = todo.pop();
      if (!f) continue;
      const cache = f.memoizedProps?.client?.getQueryCache?.();
      if (cache) return cache.getAll().map((q) => JSON.stringify(q.queryKey));
      todo.push(f.sibling, f.child);
    }
    return null;
  });

test('a whole day with the location on: no request, key, log line or row has the position or a distance', async ({ phone }) => {
  const { page } = phone;
  const wire = new Wire(page);
  const log: string[] = [];
  page.on('console', (m) => log.push(m.text()));
  await phone.open();
  const userId = await signIn(phone);
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('area-locate').click();
  await expect(page.getByTestId('area-title')).toHaveText('Downtown San Mateo');
  await phone.shot('area-found');
  await page.getByTestId('area-continue').click();
  await page.getByTestId(`dish-${DISH.padThai}`).click();
  await page.getByTestId('pins-continue').click();
  await page.getByTestId('nudge-no').click();
  await answerLimits(phone);
  await pickInFront(phone);
  await expect(page.getByTestId('pick-info')).toContainText(/\d+\smin\swalk/); // measured on the phone
  await phone.shot('walk');
  await page.getByTestId('another').click();
  await expect.poll(async () => (await picksOf(userId)).length).toBe(2);
  await expect(page.getByTestId('passing')).toHaveCount(0);
  await openYou(phone);
  await tab(page, 'Map').click();
  await tab(page, 'Today').click();
  await phone.open(); // looks for the position again
  await pickInFront(phone);
  await go(phone);
  await page.getByTestId('dine-in').click();
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  await expect.poll(() => wire.answers.length).toBe(2);

  // It did choose by distance: it asked for the options, and sent back one of them.
  expect(wire.of('POST', '/suggestion-options').length).toBeGreaterThanOrEqual(2);
  expect(wire.of('POST', '/suggestion-options').map((s) => (JSON.parse(s.body ?? '{}') as { area: string }).area)).toContain('san-mateo-downtown');
  expect(wire.all.some((s) => s.body?.includes('offering_id'))).toBe(true);

  expect(wire.all.length).toBeGreaterThan(15);
  for (const s of wire.all) {
    const sent = `${decodeURIComponent(s.path)}\n${s.body ?? ''}`;
    expect(sent, `${s.method} ${s.path}`).not.toMatch(LIKE_A_POINT);
    for (const mark of MARKS) expect(`${sent}\n${JSON.stringify(s.headers)}`, `${s.method} ${s.path}`).not.toContain(mark);
  }
  const keys = await queryKeys(phone);
  expect(keys?.length).toBeGreaterThan(3);
  for (const key of keys ?? []) expect(key).not.toMatch(LIKE_A_POINT);
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  for (const mark of MARKS) {
    expect(kept, 'storage').not.toContain(mark);
    expect(log.join('\n'), 'the log').not.toContain(mark);
  }
  expect(kept).not.toMatch(/\\"(km|distances?|position|latitude|longitude|coords)\\":/);

  const rows = JSON.stringify([
    await sql('SELECT to_jsonb(s) AS row FROM suggestion_sessions s WHERE user_id = $1::text::uuid', [userId]),
    await sql('SELECT to_jsonb(p) AS row FROM proposals p JOIN suggestion_sessions s ON s.id = p.suggestion_session_id WHERE s.user_id = $1::text::uuid', [userId]),
    await sql('SELECT to_jsonb(x) AS row FROM dish_experiences x WHERE user_id = $1::text::uuid', [userId]),
  ]);
  for (const mark of MARKS) expect(rows).not.toContain(mark);
  expect(rows).not.toMatch(/distance|latitude|longitude/i);
  expect(Object.keys(await rowsOf(userId))).toContain('dish_experiences');
});

test('the map link after Go goes to the restaurant, without where the user is', async ({ phone }) => {
  const { page } = phone;
  await begin(phone, { settings: { area: { id: 'san-mateo-downtown', follow: true } } });
  await go(phone);
  await page.getByTestId('dine-in').click();
  await expect.poll(() => phone.opened.length).toBe(1);
  for (const mark of MARKS) expect(phone.opened[0]).not.toContain(mark);
});

test('the phone moves to another area: the next pick is from there, and only the name of the area was sent', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { settings: { area: { id: 'san-mateo-downtown', follow: true } } });
  await page.context().setGeolocation({ latitude: 37.59391, longitude: -122.34371, accuracy: 10 }); // Burlingame, far from downtown San Mateo
  const wire = new Wire(page);
  await phone.open();
  await pickInFront(phone);
  await openYou(phone);
  await expect(page.getByTestId('area-name')).toHaveText('Burlingame and Millbrae, from your location');
  await phone.shot('area-follows');
  const areas = wire.of('POST', '/suggestion-sessions').map((s) => (JSON.parse(s.body ?? '{}') as { area: string }).area);
  expect(areas.at(-1)).toBe('burlingame-millbrae');
  for (const s of wire.all) expect(`${s.path}${s.body ?? ''}`).not.toMatch(LIKE_A_POINT);
  const [session] = await sql<{ area: string }>('SELECT area FROM suggestion_sessions WHERE user_id = $1::text::uuid', [userId]);
  expect(session.area).toBe('burlingame-millbrae');
  expect((await factsOf(userId)).length).toBeGreaterThan(0);
});

test('an area picked by hand stops following the phone', async ({ phone }) => {
  const { page } = phone;
  const userId = await begin(phone, { settings: { area: { id: 'san-mateo-downtown', follow: true } } });
  await changeArea(phone, 'san-mateo');
  await expect(page.getByTestId('area-name')).toHaveText('San Mateo');
  await phone.open();
  await openYou(phone);
  await expect(page.getByTestId('area-name')).toHaveText('San Mateo');
  const [session] = await sql<{ area: string }>('SELECT area FROM suggestion_sessions WHERE user_id = $1::text::uuid', [userId]);
  expect(session.area).toBe('san-mateo');
});

test.describe('without permission', () => {
  test.use({ permissions: [] });
  test('the area can be picked by hand, and an alert says why', async ({ phone }) => {
    const { page } = phone;
    await phone.open();
    await signIn(phone);
    await page.getByTestId('welcome-start').click();
    await page.getByTestId('area-locate').click();
    await expect.poll(async () => (await phone.alerts()).map((a) => a.title)).toEqual(['Location is off for Nosh']);
    await phone.shot('location-refused');
    await phone.open();
    await onboard(phone);
    await answerLimits(phone);
    await pickInFront(phone);
    await expect(page.getByTestId('pick-info')).not.toContainText('walk');
  });
});
