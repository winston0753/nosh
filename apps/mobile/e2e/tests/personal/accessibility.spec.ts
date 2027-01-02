/** What a browser can say about access: names, roles, the size of what is tapped, and words that are cut. */

import type { Page, TestInfo } from '@playwright/test';
import { answerLunch, go, pickInFront } from '../../support/app';
import { allPicks, expect, namelessControls, openSetUp, openTab, test } from '../../support/personal';
import type { Phone } from '../../support/phone';

const TAP = 44;
const SWITCHES = ['Lunch nudge on weekdays', 'Ask how lunch was', 'Turn over the pick at lunch'];
const CONTROLS = '[role="button"], button, [role="switch"], [role="link"], a[href], [role="checkbox"], [role="radio"], input';

/** Controls whose middle is on the screen and that a finger reaches, with their size. */
const reachable = (page: Page) =>
  page.evaluate((selector) => {
    return [...document.querySelectorAll<HTMLElement>(selector)].flatMap((e) => {
      const r = e.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!r.width || !top || !(e.contains(top) || top.contains(e))) return [];
      return [{ name: e.getAttribute('aria-label') ?? e.innerText ?? '', id: e.dataset.testid ?? '', x: r.x, y: r.y, w: r.width, h: r.height }];
    });
  }, CONTROLS);

/** Words on the screen that do not fit their box, or stick out of the screen. */
const clipped = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('div, h1, span')) {
      if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) continue;
      const r = e.getBoundingClientRect();
      const inside = r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      if (!inside || (r.left + r.width / 2 < 0) || r.left + r.width / 2 > innerWidth) continue;
      const text = e.innerText.replace(/\s+/g, ' ').slice(0, 60);
      const hides = getComputedStyle(e).overflowX !== 'visible' || getComputedStyle(e).textOverflow === 'ellipsis';
      if (hides && e.scrollWidth > e.clientWidth + 1) out.push(`cut at the end: "${text}"`);
      else if (hides && e.scrollHeight > e.clientHeight + 4) out.push(`cut below: "${text}"`);
      if (r.left < -1 || r.right > innerWidth + 1) out.push(`beyond the screen: "${text}"`);
    }
    return [...new Set(out)];
  });

/** Cut words are reported, not failed: Chromium measures text otherwise than iOS, and nothing shrinks to fit here. */
async function noteClipped(phone: Phone, info: TestInfo, screen: string): Promise<void> {
  await phone.still();
  const found = await clipped(phone.page);
  await phone.shot(screen);
  if (!found.length) return;
  info.annotations.push({ type: `cut words on ${screen}`, description: found.join('; ') });
   
  console.log(`cut words on ${screen}: ${found.join('; ')}`);
}

type Screens = [name: string, reach: (phone: Phone) => Promise<void>][];
/** One after the other on one phone. */
const WALK: Screens = [
  ['today', async (phone) => void (await pickInFront(phone))],
  ['map', (phone) => openTab(phone, 'Map')],
  ['town', async ({ page }) => {
    await page.locator('[data-testid^="town-"][role="button"]').first().click();
    await expect(page.getByTestId('town-card')).toBeVisible();
  }],
  ['you', (phone) => openTab(phone, 'You')],
  ['on-your-way', async (phone) => {
    await openTab(phone, 'Today');
    await go(phone);
  }],
  ['ate', async ({ page }) => {
    await page.getByTestId('did-you-eat').click();
    await expect(page.getByTestId('ate-pick')).toBeInViewport();
  }],
  ['enjoy', async (phone) => {
    await answerLunch(phone, 'ate-pick');
    await expect(phone.page.getByTestId('enjoy-yes')).toBeInViewport();
  }],
  ['payoff', async (phone) => {
    await answerLunch(phone, 'enjoy-yes');
    await expect(phone.page.getByTestId('payoff-title')).toBeInViewport();
  }],
];
const ONBOARDING: Screens = [
  ['welcome', ({ page }) => expect(page.getByTestId('welcome-start')).toBeVisible()],
  ['area-step', async ({ page }) => {
    await page.getByTestId('welcome-start').click();
    await expect(page.getByTestId('area-locate')).toBeVisible();
  }],
  ['area-list', async ({ page }) => {
    await page.getByTestId('area-pick').click();
    await expect(page.getByTestId('area-san-mateo')).toBeVisible();
  }],
  ['pins', async ({ page }) => {
    await page.getByTestId('area-san-mateo').click();
    await page.getByTestId('dish-31').click();
    await expect(page.getByTestId('pins-continue')).toBeEnabled();
  }],
  ['find-dish', async ({ page }) => {
    await page.getByTestId('find-dish').click();
    await expect(page.getByTestId('search-done')).toBeVisible();
  }],
  ['nudge', async ({ page }) => {
    await page.getByTestId('search-done').click();
    await page.getByTestId('pins-continue').click();
    await expect(page.getByTestId('nudge-yes')).toBeVisible();
  }],
];

test('every control has a name, on every screen', async ({ phone }) => {
  await phone.open();
  for (const [name, reach] of ONBOARDING) {
    await reach(phone);
    expect(await namelessControls(phone.page), name).toEqual([]);
  }
  await phone.page.getByTestId('nudge-no').click();
  for (const [name, reach] of WALK) {
    await reach(phone);
    expect(await namelessControls(phone.page), name).toEqual([]);
  }
});

test('the tabs, switches and choices say what they are', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  for (const name of ['Map', 'Today', 'You']) await expect(page.getByTestId('tab-bar').getByRole('button', { name, exact: true })).toBeVisible();
  await openTab(phone, 'You');
  await expect(page.getByRole('switch', { name: 'Ask how lunch was' })).toBeChecked();
  for (const name of ['Lunch nudge on weekdays', 'Turn over the pick at lunch']) await expect(page.getByRole('switch', { name })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Meat and fish, vegetarian' })).toBeVisible();
  await expect(page.getByTestId('price-limits').getByRole('radio')).toHaveCount(4);
  await expect(page.getByTestId('price-limits')).toHaveAttribute('role', 'radiogroup');
});

test('the focus goes down the screen on Today', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  const order: string[] = [];
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? '');
    if (['another', 'not-today', 'pick-info', 'lunch-time', 'go'].includes(id)) order.push(id);
    if (id === 'go') break;
  }
  expect(order).toEqual(['another', 'not-today', 'pick-info', 'lunch-time', 'go']);
});

test('Today can be used with the keyboard alone', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await pickInFront(phone);
  await page.getByTestId('go').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('undo-go')).toBeVisible();
});

const small = async (page: Page, but: readonly string[] = []) =>
  (await reachable(page)).filter((c) => (c.w < TAP - 0.5 || c.h < TAP - 0.5) && !but.includes(c.id || c.name) && !c.id.startsWith('town-')).map((c) => `${c.id || c.name}: ${Math.round(c.w)}x${Math.round(c.h)}`);

test('what is tapped is at least 44 by 44, on every screen', async ({ phone }) => {
  const { page } = phone;
  // The browser draws its own switch, smaller than the one of iOS. The lunch time has a test of its own below. A town's tap area may be smaller where a neighbor is near (D073).
  const found: string[] = [];
  const check = async (name: string) => {
    await phone.still();
    found.push(...(await small(page, ['lunch-time', ...SWITCHES])).map((s) => `${name}: ${s}`));
  };
  await phone.open();
  for (const [name, reach] of ONBOARDING) {
    await reach(phone);
    await check(name);
  }
  await page.getByTestId('nudge-no').click();
  for (const [name, reach] of WALK) {
    await reach(phone);
    await check(name);
  }
  expect(found).toEqual([]);
});

test('on a screen 320 wide, Skip is whole too', async ({ phone }) => {
  // Expected: all of Skip on the screen. Actual: its end is cut off, as the stickers before it have fixed sizes (LunchSheets.tsx).
  test.fail();
  await phone.page.setViewportSize({ width: 320, height: 568 });
  await openSetUp(phone);
  await pickInFront(phone);
  await go(phone);
  await phone.page.getByTestId('did-you-eat').click();
  await answerLunch(phone, 'ate-pick');
  await expect(phone.page.getByTestId('enjoy-yes')).toBeInViewport();
  await phone.shot('fault-skip-cut-320');
  await expect(phone.page.getByTestId('enjoy-skip')).toBeInViewport({ ratio: 0.99, timeout: 3000 });
});

test('the lunch time is at least 44 by 44 too', async ({ phone }) => {
  // Expected: 44 points high. Actual: 40 (`chip` in TodaySheet.tsx), with no wider tap area around it.
  test.fail();
  await openSetUp(phone);
  const box = await phone.page.getByTestId('lunch-time').boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(TAP);
  expect(box?.height).toBeGreaterThanOrEqual(TAP);
});

for (const [size, viewport] of Object.entries({ usual: { width: 393, height: 852 }, small: { width: 320, height: 568 } })) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport });

    test('onboarding: the buttons are on the screen', async ({ phone }, info) => {
      const { page } = phone;
      await phone.open();
      const buttons: Record<string, string[]> = { welcome: ['welcome-start'], 'area-step': ['area-locate', 'area-pick'], pins: ['pins-continue'], nudge: ['nudge-yes', 'nudge-no', 'nudge-later'] };
      for (const [name, reach] of ONBOARDING) {
        await reach(phone);
        await noteClipped(phone, info, `${size}-${name}`);
        for (const id of buttons[name] ?? []) await expect(page.getByTestId(id), `${name}: ${id}`).toBeInViewport({ ratio: 0.99 });
      }
    });

    test('a lunch: the buttons are on the screen', async ({ phone }, info) => {
      const { page } = phone;
      await openSetUp(phone);
      const buttons: Record<string, string[]> = {
        today: ['go', 'another', 'not-today', 'pick-info', 'lunch-time', 'tab-bar'], map: ['map-card', 'tab-bar'], you: ['you-title', 'tab-bar'],
        'on-your-way': ['dine-in', 'takeout', 'delivery', 'did-you-eat'], ate: ['ate-pick', 'ate-other', 'didnt-go'],
        enjoy: ['enjoy-yes', 'enjoy-no'], payoff: ['to-today', 'to-map', 'payoff-title'],
      };
      for (const [name, reach] of WALK) {
        await reach(phone);
        await noteClipped(phone, info, `${size}-${name}`);
        for (const id of buttons[name] ?? []) await expect(page.getByTestId(id), `${name}: ${id}`).toBeInViewport({ ratio: 0.99 });
      }
    });

    test('the end of the three, and a long name', async ({ phone }, info) => {
      const { page } = phone;
      await openSetUp(phone, { loves: [1971, 615, 83] });
      await noteClipped(phone, info, `${size}-long-name`);
      await allPicks(phone);
      await noteClipped(phone, info, `${size}-third`);
      await expect(page.getByTestId('see-again')).toBeInViewport({ ratio: 0.99 });
      await expect(page.getByTestId('deck-not-today')).toBeInViewport({ ratio: 0.99 });
    });
  });
}
