/** Helpers for the tests of the phone's own mode: what is stored, a phone with a history, other data, and fingers. */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { expect, type Locator, type Page } from '@playwright/test';
import { pickInFront, tab } from './app';
import { TUESDAY } from './clock';
import type { Phone } from './phone';
import { test as base } from './test';

export { expect } from './test';

/**
 * The shared `test`, on a page that cannot be zoomed out. What the app keeps beside the screen (the other tabs, the
 * next paintings) is wider than it, and Chromium's phone emulation then lays out every sheet at that larger size,
 * mostly outside the screen. An app has no such zoom.
 */
export const test = base.extend({
  phone: async ({ phone }, run) => {
    await phone.page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1');
      });
    });
    await run(phone);
  },
});

// --- The invented data

interface Offer {
  d: number;
  names: string[];
  price: string | null;
  no?: string[];
}
interface Restaurant {
  name: string;
  area: string;
  address: string;
  at: [number, number];
  website: string | null;
  hours: Record<string, [number, number][]>;
  offers: Offer[];
  chain?: boolean;
}
export interface Data {
  credits: string[];
  ready?: string[];
  limits?: string[];
  restaurants: Restaurant[];
  dishes: Record<string, { name: string; country: string; no?: string[] }>;
  nb: Record<string, [number, number, string][]>;
}

export const DATA: Data = JSON.parse(readFileSync(path.resolve(__dirname, '../fixtures/pilot-data.json'), 'utf8'));
/** Every area the app knows, with dishes or without. */
export const AREA_LIST: { id: string; name: string }[] = JSON.parse(readFileSync(path.resolve(__dirname, '../../src/personal/area/areas.json'), 'utf8'));
export const DOWNTOWN = 'san-mateo-downtown';
export const AREAS = [DOWNTOWN, 'san-mateo', 'burlingame-millbrae', 'daly-city'] as const;
export const FOOD_LIMITS = ['meat_and_fish', 'pork', 'beef', 'fish', 'shellfish', 'dairy', 'spicy'] as const;

export const dishId = (name: string): number => {
  const hit = Object.entries(DATA.dishes).find(([, d]) => d.name === name);
  if (!hit) throw new Error(`No dish "${name}" in the invented data.`);
  return Number(hit[0]);
};
export const placeNamed = (name: string): Restaurant => {
  const hit = DATA.restaurants.find((r) => r.name === name);
  if (!hit) throw new Error(`No restaurant "${name}" in the invented data.`);
  return hit;
};
export const offerOf = (place: string, dish: string): Offer => {
  const hit = placeNamed(place).offers.find((o) => o.d === dishId(dish));
  if (!hit) throw new Error(`${place} does not serve ${dish}.`);
  return hit;
};
/** How alike two dishes are, 0 to 1, whichever of them lists the other. */
export const alike = (a: number, b: number) =>
  Math.max(0, ...[[a, b], [b, a]].flatMap(([x, y]) => (DATA.nb[x] ?? []).filter(([id]) => id === y).map(([, s]) => s)));

/**
 * Gives the app other restaurants than those it was built with: a copy of the data is changed by `edit` on its way
 * to the page. The app, the fixtures and the build stay as they are. Call it before `phone.open()`.
 */
export async function withData({ page }: Phone, edit: (data: Data) => void): Promise<void> {
  const files = path.resolve(__dirname, '../.dist/personal/_expo/static/js/web');
  const literal = /(\w\.exports=)(\{area:"Invented Bay".*?\})(\},\d+,\[\]\);)/s;
  for (const name of readdirSync(files)) {
    const body = readFileSync(path.join(files, name), 'utf8');
    const found = literal.exec(body);
    if (!found) continue;
    const copy = JSON.parse(JSON.stringify(vm.runInNewContext(`(${found[2]})`))) as Data;
    edit(copy);
    const changed = body.slice(0, found.index) + found[1] + JSON.stringify(copy) + found[3] + body.slice(found.index + found[0].length);
    await page.route(`**/${name}`, (route) => route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: changed }));
    return;
  }
  throw new Error('withData did not find the data in the build.');
}

// --- What is on the phone

export const KEY = {
  settings: 'nosh.personal.settings.v1',
  events: 'nosh.personal.events.v1',
  shown: 'nosh.personal.shown.v1',
  announced: 'nosh.personal.announced.v1',
  early: 'nosh.personal.early.v1',
  map: 'nosh.personal.map.v1',
} as const;

export const windowOf = (date: string) => `${date}#lunch`;

export interface StoredEvent {
  id: string;
  type: string;
  windowKey: string;
  at: string;
  [more: string]: unknown;
}

export const stored = ({ page }: Phone): Promise<Record<string, string>> => page.evaluate(() => ({ ...localStorage }));
export const eventsOf = async (phone: Phone): Promise<StoredEvent[]> => JSON.parse((await stored(phone))[KEY.events] ?? '[]');
export const eventsLike = async (phone: Phone, like: Partial<StoredEvent>) =>
  (await eventsOf(phone)).filter((e) => Object.entries(like).every(([k, v]) => e[k] === v));
 
export const settingsOf = async (phone: Phone): Promise<any> => JSON.parse((await stored(phone))[KEY.settings] ?? 'null');

export interface PastLunch {
  date: string;
  dish: string;
  place: string;
  answer?: 'ate_pick' | 'didnt_go';
  enjoyed?: boolean | null;
  isNew?: boolean;
}

/** The events of earlier lunches, as the app writes them. */
export function history(lunches: readonly PastLunch[]): StoredEvent[] {
  return lunches.flatMap(({ date, dish, place, answer, enjoyed, isNew = true }) => {
    const windowKey = windowOf(date);
    const id = dishId(dish);
    const { address, website } = placeNamed(place);
    const base = { windowKey, at: `${date}T20:00:00.000Z` };
    const out: StoredEvent[] = [
      {
        ...base, id: `${windowKey}:go`, type: 'response', action: 'go', dishId: id, restaurant: place,
        pick: { dishId: id, dishName: dish, restaurant: place, address, city: 'San Mateo', website, price: offerOf(place, dish).price, why: '', isNew, minute: 735 },
      },
    ];
    const ate = answer === 'ate_pick';
    if (answer) {
      out.push({
        ...base, id: `${windowKey}:confirm`, type: 'confirm', outcome: answer, dishId: ate ? id : null, dishName: ate ? dish : null,
        restaurant: place, isNew: ate && isNew, firstPick: ate,
      });
    }
    if (enjoyed !== undefined) out.push({ ...base, id: `${windowKey}:enjoy`, type: 'enjoy', enjoyed });
    return out;
  });
}

interface SetUp {
  loves?: readonly number[];
  area?: string;
  follow?: boolean;
  /** "11:45" turns the nudge on, with iOS's permission already given. */
  nudge?: string;
  limits?: { food?: readonly string[]; price?: number | null };
  /** The pick starts face down, as a phone has it from the second lunch on. */
  reveal?: boolean;
  askAfter?: boolean;
  past?: readonly PastLunch[];
  /** Any other stored text, by its key; it goes over the rest. */
  raw?: Record<string, string>;
  /** Whether iOS allows notifications already. */
  allowed?: boolean;
}

/** Opens the app on a phone that finished onboarding earlier. Use `onboard` when onboarding itself matters. */
export async function openSetUp(phone: Phone, { loves = [31], area = DOWNTOWN, follow = false, nudge, limits = {}, reveal = false, askAfter = true, past = [], raw = {}, allowed = nudge !== undefined }: SetUp = {}, route = '/'): Promise<void> {
  const [hour, minute] = (nudge ?? '11:45').split(':').map(Number);
  const items: Record<string, string> = {
    [KEY.settings]: JSON.stringify({
      onboarded: true, seeds: loves, reminder: { enabled: nudge !== undefined, hour, minute }, revealPick: reveal, revealedWindow: null, askAfter,
      limits: { food: limits.food ?? [], price: limits.price ?? null }, area: { id: area, follow },
    }),
    ...(past.length ? { [KEY.events]: JSON.stringify(history(past)) } : {}),
    ...(allowed ? { 'e2e.notifications.permission': 'granted' } : {}),
    ...raw,
  };
  await phone.page.addInitScript((all) => {
    if (sessionStorage.getItem('e2e.set-up')) return; // only before the first start, not at a reload
    sessionStorage.setItem('e2e.set-up', '1');
    for (const [k, v] of Object.entries(all)) localStorage.setItem(k, v);
  }, items);
  await phone.open(route);
}

// --- On the screen

/** Passes on the pick in front and waits for the next one, or for the end of the three. */
export async function another(phone: Phone): Promise<void> {
  const { page } = phone;
  const { dish } = await pickInFront(phone);
  await phone.still(); // while the screen glides to a pick, the app passes over a tap
  await page.getByTestId('another').click();
  await expect(page.getByTestId('today-layer').getByTestId('title')).not.toContainText(dish);
}

/** Today's picks in order, by passing on each. Ends after the last one. */
export async function allPicks(phone: Phone): Promise<{ dish: string; place: string }[]> {
  const out: { dish: string; place: string }[] = [];
  for (let i = 0; i < 3; i += 1) {
    out.push(await pickInFront(phone));
    await another(phone);
    if (!(await phone.page.getByTestId('another').isVisible())) break;
  }
  return out;
}

export async function openTab(phone: Phone, name: 'Map' | 'Today' | 'You'): Promise<void> {
  const { page } = phone;
  await tab(page, name).click();
  await expect(page.getByTestId({ Map: 'map-card', Today: 'today-words', You: 'you-title' }[name])).toBeInViewport();
}

/** Waits until a choice in You is on, or off. Only its check mark says so: the web version leaves out the state that VoiceOver reads. */
export const expectChosen = (choice: Locator, on: boolean) => expect.poll(() => choice.evaluate((e) => e.childElementCount), { message: on ? 'chosen' : 'not chosen' }).toBe(on ? 2 : 1);

export const middle = async (it: Locator) => {
  const box = await it.boundingBox();
  if (!box) throw new Error('Not on the screen.');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, ...{ left: box.x, width: box.width } };
};

/** One finger down, moved in steps, and up again. */
export async function drag(page: Page, from: { x: number; y: number }, by: { x?: number; y?: number }, steps = 12): Promise<void> {
  // A finger, not the mouse: after a mouse drag the browser also sends a click, which no finger does.
  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', part: number) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x + (by.x ?? 0) * part, y: from.y + (by.y ?? 0) * part }] });
  await send('touchStart', 0);
  for (let i = 1; i <= steps; i += 1) await send('touchMove', i / steps);
  await send('touchEnd', 1);
  await touch.detach();
}

/** Drags the thumb of "Slide to go" over this part of its way. */
export async function slide(page: Page, part: number): Promise<void> {
  const bar = await middle(page.getByTestId('go'));
  await drag(page, { x: bar.left + 35, y: bar.y }, { x: (bar.width - 70) * part });
}

export const swipeUp = (page: Page) => drag(page, { x: 196, y: 420 }, { y: -260 });

/** What a screen reader would call a control, or nothing: controls without a name, and where they are. */
export async function namelessControls(page: Page): Promise<string[]> {
  const tree = await page.locator('body').ariaSnapshot();
  return tree.split('\n').filter((line) => /^\s*- (button|link|switch|checkbox|radio|textbox|tab|img)( \[[^\]]*\])*:?\s*$/.test(line) && !/- img/.test(line));
}

export const YESTERDAY = '2027-03-08';
export const TODAY_WINDOW = windowOf(TUESDAY);
