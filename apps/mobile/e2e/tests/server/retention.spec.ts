/**
 * Deletion after the pilot (D079), on a database and an API of its own: `nosh_test_e2e_retention` at port 8153, never
 * the ones of the other tests. The server looks 30 seconds after its start, in real time, so this file is slow.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { answerLimits, answerLunch, DISH, go, onboard } from '../../support/app';
import { afterLunch, begin, enjoy, makeAccount, openYou, PYTHON, rowsOf, seedStorage, sql, stored, Wire } from '../../support/serverMode';
import { expect, test } from '../../support/test';

const API_DIR = path.resolve(__dirname, '../../../../../services/api');
const SERVER_DIR = path.resolve(__dirname, '../../server');
const ENDED = '2026-06-30'; // more than 90 days ago by any clock that runs this

test.describe.configure({ mode: 'serial' });

// With --repeat-each two of these can run at the same time.
const lane = () => test.info().parallelIndex;
const database = () => (lane() ? `nosh_test_e2e_${lane()}_retention` : 'nosh_test_e2e_retention');
const port = () => 8153 + lane();
const url = () => `http://127.0.0.1:${port()}`;
const env = (endDate = '') => ({
  ...process.env,
  DATABASE_URL: `postgresql+asyncpg://nosh:nosh_dev@localhost:5432/${database()}`,
  APP_ENVIRONMENT: 'test', AUTH_LOCAL_DEV: 'true', OFFERING_PUBLISHABLE_SOURCES: 'mealme', OFFERING_EXPIRY_GRACE_DAYS: '0',
  SUPABASE_URL: '', SUPABASE_JWT_SECRET: '', SUPABASE_SERVICE_ROLE_KEY: '', CORS_ORIGINS: '', PILOT_END_DATE: endDate,
  PYTHONPATH: `${API_DIR}:${SERVER_DIR}`, PYTHONDONTWRITEBYTECODE: '1',
});

/** Runs a Python program to its end. */
const run = (args: string[], cwd: string, endDate = '') =>
  new Promise<{ code: number | null; out: string }>((done) => {
    const child = spawn(PYTHON, args, { cwd, env: env(endDate) });
    let out = '';
    child.stdout.on('data', (d) => (out += String(d)));
    child.stderr.on('data', (d) => (out += String(d)));
    child.on('close', (code) => done({ code, out }));
  });
const job = (endDate: string, ...args: string[]) => run(['-m', 'jobs.delete_after_pilot.delete', ...args], API_DIR, endDate);

let server: { child: ChildProcess; log: () => string } | null = null;
async function start(endDate = ''): Promise<void> {
  await stop();
  const child = spawn(PYTHON, ['-m', 'uvicorn', 'api:app', '--host', '127.0.0.1', '--port', String(port()), '--no-access-log'], { cwd: SERVER_DIR, env: env(endDate) });
  let log = '';
  child.stdout.on('data', (d) => (log += String(d)));
  child.stderr.on('data', (d) => (log += String(d)));
  server = { child, log: () => log };
  await expect.poll(async () => (await fetch(`${url()}/health/ready`).catch(() => null))?.status, { timeout: 30_000 }).toBe(200);
}
async function stop(): Promise<void> {
  const child = server?.child;
  server = null;
  if (!child || child.exitCode !== null) return;
  const gone = new Promise((done) => child.once('close', done));
  child.kill();
  await gone;
}

const q = <T>(text: string, args: unknown[] = []) => sql<T>(text, args, { database: database() });
const record = () => q<{ end_date: string; last_run_at: string | null }>('SELECT end_date::text, last_run_at::text FROM pilot_retention');
const everything = async () => JSON.stringify([...(await Promise.all(people.map((id) => rowsOf(id, { database: database() })))), await q('SELECT count(*)::int AS n FROM profiles')]);
let people: string[] = [];

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const { code, out } = await run([path.join(SERVER_DIR, 'prepare.py')], SERVER_DIR);
  expect(code, out).toBe(0);
  await start();
  people = [await makeAccount({ url: url() }), await makeAccount({ url: url(), food: ['pork'] })];
});
test.afterAll(stop);

test('a date that is none stops the server, and names the setting', async () => {
  for (const wrong of ['31/12/2026', '1767225600', '2026-13-01']) {
    const { code, out } = await run(['-m', 'uvicorn', 'api:app', '--host', '127.0.0.1', '--port', String(port() + 10)], SERVER_DIR, wrong);
    expect(code, wrong).not.toBe(0);
    expect(out, wrong).toMatch(/pilot_end_date/i);
  }
});

test('without an end date nothing changes, and the log says that none is set', async () => {
  const before = await everything();
  await start();
  await expect.poll(() => server?.log()).toContain('Pilot retention: no end date set');
  expect(await everything()).toBe(before);
  expect(await record()).toEqual([]);
  const { code, out } = await job('', '--apply');
  expect([code, out]).toEqual([0, expect.stringContaining('PILOT_END_DATE is not set here. Nothing was changed.')]);
  expect(await everything()).toBe(before);
});

test('the job without --apply changes nothing, and does not even write the date down', async () => {
  const before = await everything();
  const { code, out } = await job(ENDED);
  expect(code, out).toBe(0);
  expect(out).toContain('Dry run: nothing was written');
  expect(out).toContain(`Database: ${database()} on localhost`);
  expect(out).not.toContain('nosh_dev@');
  for (const id of people) expect(out).not.toContain(id);
  expect(await everything()).toBe(before);
  expect(await record()).toEqual([]);
});

test('a date long past that is new to the server deletes nothing for a week', async () => {
  test.slow();
  const before = await everything();
  await start(ENDED);
  await expect.poll(async () => (await record()).length, { timeout: 45_000 }).toBe(1); // the look after 30 seconds
  expect((await record())[0]).toEqual({ end_date: ENDED, last_run_at: null });
  await expect.poll(() => server?.log()).toMatch(new RegExp(`end date ${ENDED}, deletion due on 2026-09-28, allowed from`));
  expect(await everything()).toBe(before);
  const { out } = await job(ENDED, '--apply');
  expect(out).toContain('Not due');
  expect(await everything()).toBe(before);
  // Without the setting the record goes, so that the same date waits its week again.
  await start();
  await expect.poll(async () => (await record()).length).toBe(0);
  expect(server?.log()).toContain(`the earlier end date ${ENDED} was removed`);
  await job(ENDED, '--apply');
  expect((await record())[0]?.end_date).toBe(ENDED);
});

test('a week later everyone’s data is gone, and the app of somebody with an answer that waits starts over', async ({ phone }) => {
  test.setTimeout(180_000);
  const { page } = phone;
  await start(); // removes the record
  await page.route('**/v1/**', (route) => {
    const to = new URL(route.request().url());
    to.port = String(port());
    return route.continue({ url: to.href });
  });
  const userId = await begin(phone, { url: url(), loves: [DISH.padThai] });
  people.push(userId);
  await go(phone);
  await expect.poll(async () => (await q('SELECT 1 FROM proposal_responses')).length).toBe(1);
  await phone.goOffline();
  await afterLunch(phone);
  await answerLunch(phone, 'ate-pick');
  await enjoy(phone);
  expect((await stored(phone))?.[userId]).toHaveLength(1);

  await job(ENDED, '--apply');
  await sql(`UPDATE pilot_retention SET first_seen_at = now() - interval '7 days 1 minute'`, [], { database: database(), write: true });
  const before = await everything();
  const dry = await job(ENDED);
  expect(dry.out).toContain('Due now: yes');
  expect(await everything()).toBe(before);
  const shared = await q<{ n: number }>('SELECT count(*)::int AS n FROM dish_offerings');

  await start(ENDED); // the server does it by itself
  await expect.poll(async () => (await record())[0]?.last_run_at, { timeout: 45_000 }).not.toBeNull();
  await expect.poll(() => server?.log()).toContain('Deletion ran');
  for (const id of people) expect(await rowsOf(id, { database: database() }), 'personal rows').toEqual({ profiles: 1 });
  expect(await q('SELECT count(*)::int AS n FROM dish_offerings')).toEqual(shared);
  // There is no sign-in service here, so the identities are left and counted, each with a profile that says nothing.
  const [{ row }] = await q<{ row: Record<string, unknown> }>('SELECT to_jsonb(p) AS row FROM profiles p WHERE user_id = $1::text::uuid', [userId]);
  expect(Object.values(row).filter((v) => v === userId).length).toBe(1);
  console.log('What stays of a user:', JSON.stringify({ ...row, user_id: '(the ID)' }));
  expect(server?.log()).toContain(`could not be deleted: ${people.length}`);
  expect(server?.log()).not.toContain(userId);

  await seedStorage(phone, {}); // closes the app, which would send the answer at once
  const wire = new Wire(page);
  await phone.goOnline();
  await phone.open();
  await expect(page.getByTestId('welcome-title').or(page.getByTestId('food-limits')).or(page.getByTestId('dev-sign-in'))).toBeVisible();
  await phone.shot('after-the-pilot');
  if (await page.getByTestId('welcome-title').isVisible()) await onboard(phone, { loves: [DISH.tonkotsu] });
  await answerLimits(phone);
  // Another lunch, without the one from before.
  await expect.poll(async () => (await q('SELECT 1 FROM suggestion_sessions')).length).toBe(1);
  await page.getByTestId('turn-over').or(page.getByTestId('pick-info')).first().waitFor();
  await expect(page.getByTestId('today-layer')).not.toContainText('On your way');
  await expect.poll(() => stored(phone)).toBeNull(); // the pick is gone, so the server refuses the answer for good
  expect(wire.answers.map((a) => a.status).filter((status) => status !== 404)).toEqual([]);
  await phone.answerAlert('Your answer was not saved');
  await phone.shot('after-the-pilot-again');
  expect((await q('SELECT 1 FROM dish_experiences')).length).toBe(0);
  await openYou(phone);
  await expect(page.getByTestId('you-layer')).not.toContainText('Somewhere Thai');
});
