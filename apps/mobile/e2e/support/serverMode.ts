/** What the tests of the server mode need beside support/app.ts: the API and its database directly, and quick accounts. */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, type Page, type Request } from '@playwright/test';
import { answerLunch, DISH, pickInFront, tab } from './app';
import { at, BEFORE_LUNCH, TUESDAY } from './clock';
import type { Phone } from './phone';

const API_DIR = path.resolve(__dirname, '../../../../services/api');
const SERVER_DIR = path.resolve(__dirname, '../server');
export const PYTHON = path.join(API_DIR, '.venv/bin/python');
export const API_URL = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8152}`;
export const LUNCH = `${TUESDAY}#lunch`;
/** Where lunch is unless a test says otherwise. */
export const AREA = 'san-mateo-downtown';

// --- The database

interface Question {
  database?: string;
  /** Only for the database of retention.spec.ts. */
  write?: boolean;
}

/** Rows of a read-only query, `$1` and so on for the values. */
export function sql<T = Record<string, unknown>>(text: string, args: readonly unknown[] = [], options: Question = {}): Promise<T[]> {
  return new Promise((done, fail) => {
    const child = execFile(PYTHON, [path.join(SERVER_DIR, 'query.py')], { maxBuffer: 1 << 26 }, (error, out, err) => {
      if (error) fail(new Error(`${text}\n${err || error.message}`));
      else done(JSON.parse(out) as T[]);
    });
    child.stdin?.end(JSON.stringify({ sql: text, args, ...options }));
  });
}

export interface MealRow {
  id: string;
  proposal_id: string;
  outcome: 'ate_pick' | 'ate_other' | 'didnt_go';
  dish_id: number | null;
  /** The user's own words, for a dish that is not in the catalog. */
  dish_name: string | null;
  /** The catalog's name of the dish. */
  dish: string | null;
  /** Every later answer about this meal, in order. */
  events: { kind: string; enjoyment_answered: boolean; enjoyed: boolean | null }[];
}

/** The meals of one account as the database has them. */
export const mealsOf = (userId: string) =>
  sql<MealRow>(
    `SELECT x.id, x.proposal_id, x.outcome, x.dish_id, x.dish_name, (SELECT d.name FROM dishes d WHERE d.id = x.dish_id) AS dish,
       (SELECT coalesce(json_agg(json_build_object('kind', e.kind, 'enjoyment_answered', e.enjoyment_answered, 'enjoyed', e.enjoyed) ORDER BY e.sequence), '[]')
          FROM dish_experience_events e WHERE e.experience_id = x.id) AS events
     FROM dish_experiences x WHERE x.user_id = $1::text::uuid ORDER BY x.created_at`,
    [userId],
  );

export interface PickRow {
  id: string;
  dish_id: number;
  place_id: string;
  sequence_number: number;
  superseded_reason: string | null;
  response: string | null;
  state: string;
  area: string;
  window: string;
  offering_id: string;
}

/** Every pick of one account, oldest first, with its answer. */
export const picksOf = (userId: string) =>
  sql<PickRow>(
    `SELECT p.id, p.dish_id, p.place_id, p.offering_id, p.sequence_number, p.superseded_reason, r.response, s.state, s.area, s.meal_window_key AS window
     FROM proposals p JOIN suggestion_sessions s ON s.id = p.suggestion_session_id LEFT JOIN proposal_responses r ON r.proposal_id = p.id
     WHERE s.user_id = $1::text::uuid ORDER BY s.meal_window_key, p.sequence_number`,
    [userId],
  );

/** In every table with a `user_id`: how many rows are this account's. */
export async function rowsOf(userId: string, options: Question = {}): Promise<Record<string, number>> {
  const tables = await sql<{ name: string }>(
    `SELECT c.table_name AS name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND c.column_name = 'user_id' AND t.table_type = 'BASE TABLE' ORDER BY 1`,
    [],
    options,
  );
  const counts = await sql<{ name: string; n: number }>(
    tables.map(({ name }) => `SELECT '${name}' AS name, count(*)::int AS n FROM "${name}" WHERE user_id = $1::text::uuid`).join(' UNION ALL '),
    [userId],
    options,
  );
  return Object.fromEntries(counts.filter((c) => c.n > 0).map((c) => [c.name, c.n]));
}

// --- The API

export interface Reply<T> {
  status: number;
  body: T;
}

/** A request of the test itself, not of the page.  `now` is what the server takes for the time. */
export async function call<T = unknown>(
  userId: string, method: string, route: string, body?: unknown, { now = BEFORE_LUNCH, url = API_URL }: { now?: Date; url?: string } = {},
): Promise<Reply<T>> {
  const res = await fetch(`${url}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userId}`, 'X-E2E-Now': String(now.getTime()) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

/** The same, and it must work. */
export async function ask<T = unknown>(...args: Parameters<typeof call>): Promise<T> {
  const { status, body } = await call<T>(...args);
  if (status >= 300) throw new Error(`${args[1]} ${args[2]}: ${status} ${JSON.stringify(body)}`);
  return body;
}

// --- Accounts

export interface Setup {
  loves?: readonly number[];
  /** As in src/personal/limits.ts. */
  food?: readonly string[];
  /** In cents; null is any price. */
  price?: number | null;
  area?: string;
  userId?: string;
  /** What the phone's settings say beside the defaults. */
  settings?: Record<string, unknown>;
  url?: string;
}

/** An account that has answered every question, made with the same requests as onboarding (src/server/moveInSteps.ts). */
export async function makeAccount({ loves = [DISH.padThai], food = [], price = 2500, userId = randomUUID(), url }: Setup = {}): Promise<string> {
  const lunch = {
    meal_type: 'lunch', enabled: true, local_window_start: '12:15', local_window_end: '15:00', active_days: [0, 1, 2, 3, 4, 5, 6],
    price_ceiling: null, price_limit_cents: price, notifications_enabled: false,
  };
  await ask(userId, 'PUT', '/v1/me/meal-schedule', { time_zone: 'America/Los_Angeles', meals: [lunch] }, { url });
  await ask(userId, 'PUT', '/v1/me/onboarding', { food_limits: food, loved_dish_ids: loves, completed: true }, { url });
  return userId;
}

const SECURE = 'e2e.secure.';
const SETTINGS = 'nosh.personal.settings.v1';
const MOVED = 'nosh.server.moved.v1';
export const ANSWERS = 'nosh.server.answers.v1';

/** Writes to the phone's storage without starting the app. */
export async function seedStorage({ page }: Phone, values: Record<string, string>): Promise<void> {
  const blank = '**/blank-page-of-the-test';
  await page.route(blank, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Blank</title>' }));
  await page.goto('/blank-page-of-the-test');
  await page.evaluate((all) => Object.entries(all).forEach(([k, v]) => localStorage.setItem(k, v)), values);
  await page.unroute(blank);
}

/**
 * Opens the app on a phone that `userId` uses already, the pick face up.  Leaves out sign-in and onboarding, which
 * accounts.spec.ts and onboarding.spec.ts go through: they take ten seconds a test.
 */
export async function openAs(phone: Phone, userId: string, { area = AREA, settings = {} }: Setup = {}): Promise<void> {
  await seedStorage(phone, {
    [`${SECURE}nosh_dev_token`]: userId,
    [MOVED]: JSON.stringify([userId]),
    [SETTINGS]: JSON.stringify({ onboarded: true, revealPick: false, area: { id: area, follow: false }, ...settings }),
  });
  await phone.open();
}

/** A new account on Today with its first pick.  Returns its number. */
export async function begin(phone: Phone, setup: Setup = {}): Promise<string> {
  const userId = await makeAccount(setup);
  await openAs(phone, userId, setup);
  await pickInFront(phone);
  return userId;
}

// --- After lunch

/** From "On your way" to the first question, at one o'clock unless it is later. */
export async function afterLunch(phone: Phone, time = '13:00'): Promise<void> {
  const { page } = phone;
  const moment = at(TUESDAY, time);
  if ((await page.evaluate(() => Date.now())) < moment.getTime()) await phone.waitUntil(moment);
  await page.getByTestId('did-you-eat').click();
  await expect(page.getByTestId('ate-pick')).toBeInViewport();
}

/**
 * To a later lunch, until its pick is there.  The leap can also jump over the 20 seconds that a request just sent has,
 * and the app then says "No connection", as it should; this presses "Try again", as a user would.
 */
export async function toLunch(phone: Phone, moment: Date): Promise<void> {
  const { page } = phone;
  await phone.waitUntil(moment);
  const again = page.getByTestId('try-again').or(page.getByRole('button', { name: /^No connection/ }));
  await expect(async () => {
    if (await again.first().isVisible()) await again.first().click();
    await expect(page.getByTestId('turn-over').or(page.getByTestId('pick-info')).first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

/**
 * For a test that says "Not for me" to a dish: once two people said so, nobody gets the dish there any more (D068), and
 * other tests count on it.  Without the account's data its answer does not count.
 */
export const forget = (userId: string) => ask(userId, 'DELETE', '/v1/me/product-data');

/** "Something else", then "What did you eat?". */
export async function eatOther(phone: Phone): Promise<void> {
  await answerLunch(phone, 'ate-other');
  await expect(phone.page.getByTestId('other-panel')).toBeVisible();
  await phone.wait(1); // the same pause as `answerLunch` has
}

/** "Yes!", and the payoff that comes then. */
export async function enjoy(phone: Phone, button: 'enjoy-yes' | 'enjoy-no' | 'enjoy-skip' = 'enjoy-yes'): Promise<void> {
  await answerLunch(phone, button);
  await expect(phone.page.getByTestId('payoff-title')).toBeInViewport();
  await phone.wait(1); // the flight to the map; a tab pressed in its first moment is taken back to the map
}

/** What waits on the phone to be sent, by account; null when nothing is stored. */
export const stored = async (phone: Phone): Promise<Record<string, unknown[]> | null> =>
  JSON.parse((await phone.page.evaluate((key) => localStorage.getItem(key), ANSWERS)) ?? 'null') as Record<string, unknown[]> | null;

export const openYou = async ({ page }: Phone): Promise<void> => {
  await tab(page, 'You').click();
  await expect(page.getByTestId('you-title')).toBeInViewport();
};

/**
 * Another area on You.  Web only: once a pick was passed, its painting lies beside the screen and makes the page wider
 * than it.  The browser then widens the sheets too, and the rows end up out of reach, so the page is cut off first.
 */
export async function changeArea(phone: Phone, area: string): Promise<void> {
  const { page } = phone;
  await openYou(phone);
  await page.addStyleTag({ content: 'html, body, #root { overflow: clip !important; max-width: 100vw }' });
  await page.getByTestId('change-area').click();
  await page.getByTestId(`area-${area}`).click();
}

/** Signs out on You.  Ends at the sign-in. */
export async function signOut(phone: Phone): Promise<string> {
  await openYou(phone);
  await phone.page.getByTestId('sign-out').click();
  const { message } = await phone.answerAlert('Sign out?', 'Sign out');
  await expect(phone.page.getByTestId('dev-sign-in')).toBeVisible();
  return message;
}

// --- Requests

export interface Sent {
  method: string;
  /** With the query. */
  path: string;
  url: string;
  body: string | null;
  headers: Record<string, string>;
  /** When, by the clock of the page. */
  at: number;
  /** The status that the page got; null without an answer. */
  status: number | null;
}

/** Writes down every request of the page to the API from now on. */
export class Wire {
  readonly all: Sent[] = [];

  constructor(page: Page) {
    const open = new Map<Request, Sent>();
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (!url.pathname.startsWith('/v1/')) return;
      const headers = r.headers();
      const sent = { method: r.method(), path: url.pathname + url.search, url: r.url(), body: r.postData(), headers, at: Number(headers['x-e2e-now']), status: null };
      this.all.push(sent);
      open.set(r, sent);
    });
    page.on('response', (r) => {
      const sent = open.get(r.request());
      if (sent) sent.status = r.status();
    });
  }

  /** `part` of the path, or a test of it with the query. */
  of(method: string, part: string | RegExp): Sent[] {
    return this.all.filter((s) => s.method === method && (typeof part === 'string' ? s.path.split('?')[0].endsWith(part) : part.test(s.path)));
  }

  /** The answers after lunch, in the order they were sent: "ate" and "enjoyed". */
  get answers(): (Sent & { what: 'ate' | 'enjoyed' })[] {
    return this.all
      .filter((s) => s.method === 'POST' && /^\/v1\/meals(\/[^/]+\/enjoyment)?$/.test(s.path))
      .map((s) => ({ ...s, what: s.path === '/v1/meals' ? 'ate' : 'enjoyed' }));
  }
}

/**
 * Waits until both answers have been tried and given up for now: each try is three requests, two seconds apart in all
 * (src/server/api.ts), when nothing answers.  A request that is still to be repeated goes out even after sign-out with
 * the developer sign-in; with Supabase it would find no token.
 */
export async function triesOver(wire: Wire, tries = 2): Promise<void> {
  await expect.poll(() => wire.answers.length, { message: 'the first tries to send the answers', timeout: 15_000 }).toBe(3 * tries);
}

// --- Lunch after lunch, without the page

export interface Session {
  id: string;
  state: string;
  picks_left: number | null;
  current_proposal: { id: string; place_id: string; dish: { id: number; name: string } | null; distance_meters: number | null } | null;
  nothing_fits: { blocked_by: string[]; price_raise: { price_limit_cents: number } | null } | null;
}

/** Opens the lunch of each day in each area in turn and passes on every pick, half an hour before lunch. */
export async function passOnEverything(userId: string, days: readonly string[], areas: readonly string[] = [AREA]): Promise<void> {
  for (const [i, day] of days.entries()) {
    const options = { now: at(day, '11:30') };
    const body = { meal_window_key: `${day}#lunch`, area: areas[i % areas.length] };
    let pick = (await ask<Session>(userId, 'POST', '/v1/suggestion-sessions', body, options)).current_proposal;
    while (pick) {
      const answer = { response: 'another', client_event_id: `${pick.id}:another` };
      pick = (await ask<{ next_proposal: Session['current_proposal'] }>(userId, 'POST', `/v1/proposals/${pick.id}/responses`, answer, options)).next_proposal;
    }
  }
}

export interface PickFacts {
  window: string;
  sequence_number: number;
  dish_id: number;
  dish: string;
  place: string;
  area: string;
  proteins: string[];
  contains: string[];
  ingredients: string[];
  spice: number;
  price_cents: number | null;
  /** Open at a quarter past twelve on the day of the lunch, and for half an hour more. */
  open: boolean;
  chain: boolean;
}

/** Every pick ever shown to an account, with what the catalog, the menu and the restaurant's hours say about it. */
export const factsOf = (userId: string) =>
  sql<PickFacts>(
    `SELECT s.meal_window_key AS window, p.sequence_number, d.id AS dish_id, d.name AS dish, l.canonical_name AS place, a.area, a.is_chain AS chain,
       d.proteins, d.typically_contains AS contains, d.spice,
       ARRAY(SELECT lower(i.name) FROM dish_ingredients i WHERE i.dish_id = d.id) AS ingredients,
       (SELECT min(m.price_cents) FROM offering_evidence e JOIN menu_items m ON m.id = e.menu_item_id WHERE e.offering_id = p.offering_id) AS price_cents,
       EXISTS (SELECT 1 FROM place_hours h WHERE h.place_id = p.place_id AND h.open_minute <= 735 AND h.close_minute >= 765
                 AND h.weekday = extract(isodow FROM split_part(s.meal_window_key, '#', 1)::date)::int - 1) AS open
     FROM proposals p JOIN suggestion_sessions s ON s.id = p.suggestion_session_id JOIN dishes d ON d.id = p.dish_id
       JOIN places l ON l.id = p.place_id JOIN pilot_places a ON a.place_id = p.place_id
     WHERE s.user_id = $1::text::uuid ORDER BY s.meal_window_key, p.sequence_number`,
    [userId],
  );

const MEATLESS = ['cheese', 'egg', 'legume', 'none', 'tofu'];
const has = (f: PickFacts, food: string) => f.proteins.includes(food) || f.contains.includes(food) || f.ingredients.some((i) => new RegExp(`\\b${food}\\b`).test(i));

/** D063 by the catalog's facts, written here again on purpose: whether a dish shows what someone does not eat. */
export const BREAKS: Record<string, (f: PickFacts) => boolean> = {
  meat_and_fish: (f) => f.proteins.some((p) => !MEATLESS.includes(p)) || ['fish', 'shellfish'].some((x) => f.contains.includes(x)),
  pork: (f) => has(f, 'pork'),
  beef: (f) => has(f, 'beef'),
  fish: (f) => has(f, 'fish'),
  shellfish: (f) => has(f, 'shellfish') || has(f, 'shrimp'),
  dairy: (f) => has(f, 'dairy') || has(f, 'cheese'),
  spicy: (f) => f.spice >= 2,
};
