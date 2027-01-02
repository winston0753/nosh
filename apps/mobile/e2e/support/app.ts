/** Steps through the app that most tests need. What they find is by test ID, as in the Jest tests. */

import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { Phone } from './phone';

/** Dishes of the invented data (e2e/fixtures/dishes.txt) with a painting, in the strip of onboarding. */
export const DISH = { padThai: 31, tonkotsu: 16, butterChicken: 60, cheeseburger: 147 } as const;

export const tab = (page: Page, name: 'Map' | 'Today' | 'You') => page.getByTestId('tab-bar').getByRole('button', { name, exact: true });

export interface Onboarding {
  /** The ID of an area in src/personal/area/areas.json. */
  area?: string;
  loves?: readonly number[];
  /** "Yes, remind me". */
  nudge?: boolean;
  /** Called on every step, for pictures. */
  onStep?: (step: 'welcome' | 'area' | 'area-list' | 'pins' | 'pinned' | 'nudge') => Promise<void>;
}

/** From the welcome to the end of the nudge. What follows is the home screen, or with an account its two questions. */
export async function onboard({ page }: Phone, { area = 'san-mateo-downtown', loves = [DISH.padThai], nudge = false, onStep = async () => undefined }: Onboarding = {}) {
  await expect(page.getByTestId('welcome-title')).toBeVisible();
  await onStep('welcome');
  await page.getByTestId('welcome-start').click();
  await expect(page.getByTestId('area-step')).toBeVisible();
  await onStep('area');
  await page.getByTestId('area-pick').click();
  await expect(page.getByTestId(`area-${area}`)).toBeVisible();
  await onStep('area-list');
  await page.getByTestId(`area-${area}`).click();
  await expect(page.getByTestId('pin-sheet')).toBeVisible();
  await onStep('pins');
  for (const id of loves) await page.getByTestId(`dish-${id}`).click();
  if (loves.length) {
    await onStep('pinned');
    await page.getByTestId('pins-continue').click();
  } else {
    await page.getByTestId('pins-skip').click();
  }
  await expect(page.getByTestId('nudge-sheet')).toBeVisible();
  await onStep('nudge');
  await page.getByTestId(nudge ? 'nudge-yes' : 'nudge-no').click();
}

/** Signs in on the developer screen, as somebody new unless told otherwise. Returns the user number. */
export async function signIn({ page }: Phone, userId: string = randomUUID()): Promise<string> {
  await page.getByTestId('user-id').fill(userId);
  await page.getByTestId('dev-go').click();
  return userId;
}

export interface Limits {
  /** As in src/personal/limits.ts: 'pork', 'dairy'... */
  food?: readonly string[];
  /** In cents, or 'any'. */
  price?: number | 'any';
  onStep?: (step: 'food-limits' | 'price-limit') => Promise<void>;
}

/** The two questions that only an account has, after onboarding. */
export async function answerLimits({ page }: Phone, { food = [], price = 2500, onStep = async () => undefined }: Limits = {}) {
  await expect(page.getByTestId('food-limits')).toBeVisible();
  for (const id of food) await page.getByTestId(`limit-${id}`).click();
  await onStep('food-limits');
  await page.getByTestId('limits-done').click();
  await expect(page.getByTestId('price-limit')).toBeVisible();
  await page.getByTestId(`price-${price}`).click();
  await onStep('price-limit');
  await page.getByTestId('price-done').click();
}

/** The dish and the restaurant in front on Today. Waits until a pick is there. */
export async function pickInFront({ page }: Phone): Promise<{ dish: string; place: string }> {
  const layer = page.getByTestId('today-words'); // not "One moment. Finding another pick.", which lies over it
  await expect(page.getByTestId('passing')).toHaveCount(0);
  await expect(layer.getByTestId('pick-info')).toBeInViewport();
  const label = async (id: string) => (await layer.getByTestId(id).getAttribute('aria-label')) ?? '';
  // "Pad thai, Thai" and "Somewhere Thai (Invented). $15.50 · till 9:00"
  const facts = await label('pick-info');
  const dish = await layer.getByTestId('title').innerText();
  return { dish: dish.replace(/\u00a0.*$/s, '').trim(), place: facts.replace(/\. (?=\$|till |\d+ min|Market price).*$/s, '').replace(/\. $/, '') };
}

/** Taps the bar and lets the five seconds of Undo run out. */
export async function go(phone: Phone): Promise<void> {
  const { page } = phone;
  await page.getByTestId('go').click();
  await expect(page.getByTestId('undo-go')).toBeVisible();
  await phone.wait(6);
  await expect(page.getByTestId('undo-go')).toBeHidden();
  await expect(page.getByTestId('tell-when')).toContainText('tell Nosh how it went');
}

/**
 * Answers a question after lunch by the button's test ID: 'ate-pick', 'enjoy-yes'... The app takes a tap within
 * 0.4 seconds of the question for the second half of a double tap, so this lets a second pass first.
 */
export async function answerLunch(phone: Phone, button: string): Promise<void> {
  const it = phone.page.getByTestId(button);
  await expect(it).toBeInViewport();
  await phone.wait(1);
  await it.click();
}
