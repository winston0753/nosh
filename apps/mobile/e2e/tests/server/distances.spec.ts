/**
 * No exact distances on the server (D079). The older restaurant suggestions by location have no screen in a build of
 * the server mode: app/(app) sends everything to the personal screens. So they are asked for through the API, in San
 * Francisco, where the app's fictional restaurants are. Dish lunches by area must work as before.
 */

import { at, TUESDAY } from '../../support/clock';
import { pickInFront } from '../../support/app';
import { ask, begin, call, LUNCH, makeAccount, sql, type Session } from '../../support/serverMode';
import { expect, test } from '../../support/test';

/** Two corners of one cell of 0.005 degrees, and a point a few steps north of the second, in the next cell. */
const CORNER = { latitude: 37.7701, longitude: -122.4199 };
const OTHER_CORNER = { latitude: 37.7749, longitude: -122.4151 };
const NEXT_CELL = { latitude: 37.7752, longitude: -122.4151 };

interface Proposal {
  id: string;
  place_name: string;
  kind_of_proposal: string;
  distance_meters: number | null;
  total_score: number;
  score_components: Record<string, number>;
  reason_codes: string[];
}

/** Every restaurant that one user is offered, in order. */
async function walk(location: { latitude: number; longitude: number }): Promise<{ userId: string; offers: Proposal[] }> {
  const userId = await makeAccount();
  const offers: Proposal[] = [];
  const s = await ask<Session>(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: LUNCH, location });
  let next = s.current_proposal as unknown as Proposal | null;
  while (next) {
    offers.push(next);
    next = (await ask<{ next_proposal: Proposal | null }>(userId, 'POST', `/v1/proposals/${next.id}/responses`, { response: 'another', client_event_id: `${next.id}:another` })).next_proposal;
  }
  return { userId, offers };
}
/** By restaurant. "exploration" is drawn by lot for each user, and the order and the total follow from it. */
const near = (offers: Proposal[]) =>
  Object.fromEntries(offers.map((o) => [o.place_name, [o.score_components.distance, o.reason_codes.includes('nearby')]]).sort());

test('two users in one cell get the same restaurants with the same distance scores, and no distance', async () => {
  const [one, two] = await Promise.all([walk(CORNER), walk(OTHER_CORNER)]);
  expect(one.offers.length).toBeGreaterThan(2);
  expect(one.offers.every((o) => o.kind_of_proposal === 'restaurant')).toBe(true);
  expect([...one.offers, ...two.offers].map((o) => o.distance_meters).filter((d) => d !== null)).toEqual([]);
  expect(near(two.offers)).toEqual(near(one.offers));
});

test('a user in the next cell gets other distance scores', async () => {
  const [one, next] = await Promise.all([walk(OTHER_CORNER), walk(NEXT_CELL)]);
  const [here, there] = [near(one.offers), near(next.offers)];
  const both = Object.keys(here).filter((name) => there[name]);
  expect(both.length).toBeGreaterThan(0);
  for (const name of both) expect(there[name][0], name).not.toBe(here[name][0]);
  expect(next.offers.map((o) => o.distance_meters).filter((d) => d !== null)).toEqual([]);
});

test('no stored row has the point, the middle of its cell, or a distance', async () => {
  const { userId, offers } = await walk(CORNER);
  const rows = JSON.stringify(
    await sql(
      `SELECT to_jsonb(s) AS session, (SELECT json_agg(to_jsonb(p)) FROM proposals p WHERE p.suggestion_session_id = s.id) AS proposals
       FROM suggestion_sessions s WHERE s.user_id = $1::text::uuid`,
      [userId],
    ),
  );
  expect(offers.length).toBeGreaterThan(0);
  for (const mark of ['37.770', '122.419', '37.7725', '122.4175', 'latitude', 'longitude', 'distance_m', 'meters']) expect(rows).not.toContain(mark);
  const columns = await sql<{ c: string }>(`SELECT table_name || '.' || column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND column_name ~ 'distance|latitude|longitude'`);
  expect(columns).toEqual([]);
});

test('in the whole database no proposal has a distance, whatever the other tests did', async () => {
  const bad = await sql(`SELECT id FROM proposals WHERE to_jsonb(proposals)::text ~ '"distance_meters": *[0-9]|"distance_m": *[0-9]'`);
  expect(bad).toEqual([]);
});

test('a request must say where: an area or a location, and not both', async () => {
  const userId = await makeAccount();
  const both = await call(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: LUNCH, area: 'san-mateo', location: CORNER });
  const none = await call(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: LUNCH });
  expect([both.status, none.status]).toEqual([422, 422]);
  expect(JSON.stringify(both.body)).not.toContain('37.77'); // an error does not repeat the point
});

test('a dish lunch is as before, and stores the name of its area only', async ({ phone }) => {
  const userId = await begin(phone);
  const { dish } = await pickInFront(phone);
  const s = await ask<Session & { anchor_source: string; area: string }>(userId, 'POST', '/v1/suggestion-sessions', { meal_window_key: LUNCH, area: 'san-mateo-downtown' }, { now: at(TUESDAY, '11:40') });
  expect(s.current_proposal?.dish?.name).toBe(dish);
  expect(s.current_proposal?.distance_meters).toBeNull();
  const [row] = await sql<{ row: Record<string, unknown> }>('SELECT to_jsonb(s) AS row FROM suggestion_sessions s WHERE user_id = $1::text::uuid', [userId]);
  expect(row.row).toMatchObject({ area: 'san-mateo-downtown', anchor_source: 'area', candidate_queue: [] });
  expect(JSON.stringify(row)).not.toMatch(/37\.\d{2,}|122\.\d{2,}/);
});

test('the older screens lead to the personal ones in this build', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  for (const route of ['/', '/history', '/progress', '/schedule', '/settings']) {
    await phone.open(route);
    await expect(page.getByTestId('home'), route).toBeVisible();
    await expect(page.locator('body'), route).not.toContainText(/\bkm\b/);
  }
});
