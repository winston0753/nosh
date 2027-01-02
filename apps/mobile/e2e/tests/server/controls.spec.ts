/** Every screen with an account: reload, back and forward, names and sizes of the controls, and text that does not fit. */

import type { Page } from '@playwright/test';
import { answerLimits, answerLunch, go, onboard, pickInFront, signIn, tab } from '../../support/app';
import { afterLunch, begin, enjoy, openYou } from '../../support/serverMode';
import { expect, test } from '../../support/test';
import type { Phone } from '../../support/phone';

const SCREENS = [
  { route: '/personal', there: (p: Page) => p.getByTestId('pick-info') },
  { route: '/personal/history', there: (p: Page) => p.getByText('Dishes you’ve eaten') },
  { route: '/personal/settings', there: (p: Page) => p.getByTestId('sign-out') },
  // A start here goes home, because the account's answers are not loaded yet. From You they open (the next test).
  { route: '/personal/account?edit=food', there: (p: Page) => p.getByTestId('pick-info') },
  { route: '/personal/onboarding?mode=edit', there: (p: Page) => p.getByTestId('pins-done') },
];

interface Control { name: string; id: string | null; role: string; w: number; h: number }
/** What can be pressed on the screen now, and not under something else. */
const controls = (page: Page): Promise<Control[]> =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, [role=button], [role=link], [role=checkbox], [role=radio], [role=switch]')];
    return all.flatMap((e) => {
      const box = e.getBoundingClientRect();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      if (!box.width || !box.height || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return [];
      const top = document.elementFromPoint(x, y);
      if (!top || !(e.contains(top) || top.contains(e))) return [];
      const name = (e.getAttribute('aria-label') ?? e.getAttribute('placeholder') ?? e.innerText ?? '').trim();
      const role = e.getAttribute('role') ?? e.tagName.toLowerCase();
      return [{ name, id: e.getAttribute('data-testid'), role, w: Math.round(box.width), h: Math.round(box.height) }];
    });
  });

/** Words cut off by their own box or by the edge of the screen. */
const clipped = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const bad: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('div, span, h1, button')) {
      if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) continue;
      const box = e.getBoundingClientRect();
      const style = getComputedStyle(e);
      if (!box.width || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth || style.visibility === 'hidden') continue;
      const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, box.x + box.width / 2)), Math.min(innerHeight - 1, Math.max(0, box.y + box.height / 2)));
      if (!top || !(e.contains(top) || top.contains(e))) continue;
      const cut = style.overflow !== 'visible' && (e.scrollWidth > e.clientWidth + 1 || (e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 3));
      const off = box.right > innerWidth + 1 || box.left < -1;
      if (cut || off) bad.push(`${off ? 'beyond the edge' : 'cut'}: "${e.innerText.slice(0, 60)}"`);
    }
    return [...new Set(bad)];
  });

/** Goes through the whole app once and stops at every state. */
async function tour(phone: Phone, look: (name: string) => Promise<void>): Promise<void> {
  const { page } = phone;
  await phone.open();
  await look('sign-in');
  await signIn(phone);
  await onboard(phone, { onStep: async (step) => (await phone.still(), look(`onboarding-${step}`)) });
  await answerLimits(phone, { onStep: (step) => look(step) });
  await pickInFront(phone);
  await phone.still();
  await look('today');
  await page.getByTestId('pick-info').click();
  await phone.still();
  await look('pick-info');
  await page.getByText('Close', { exact: true }).click();
  await tab(page, 'Map').click();
  await phone.still();
  await look('map');
  await openYou(phone);
  await phone.still();
  await look('you');
  for (const id of ['change-time', 'change-area', 'delete-account']) {
    await page.getByTestId(id).scrollIntoViewIfNeeded();
    await phone.still();
    await look(`you-at-${id}`);
  }
  await tab(page, 'Today').click();
  await go(phone);
  await phone.still();
  await look('going');
  await afterLunch(phone);
  await phone.still();
  await look('did-you-eat');
  await answerLunch(phone, 'ate-other');
  await phone.still();
  await look('what-did-you-eat');
  await page.getByTestId('other-back').click();
  await answerLunch(phone, 'ate-pick');
  await phone.still();
  await look('did-you-enjoy');
  await enjoy(phone);
  await phone.still();
  await look('payoff');
}

test('reload, back and forward on every screen', async ({ phone }) => {
  test.slow();
  const { page } = phone;
  await begin(phone);
  await expect(page.getByTestId('pick-info')).toBeVisible();
  for (const { route, there } of SCREENS) {
    await phone.open(route);
    await expect(there(page), route).toBeVisible();
    await page.reload();
    await expect(there(page), `${route}, again`).toBeVisible();
  }
  for (const { route, there } of [...SCREENS].reverse().slice(1)) {
    await page.goBack();
    await expect(there(page), `back to ${route}`).toBeVisible();
  }
  for (const { route, there } of SCREENS.slice(1)) {
    await page.goForward();
    await expect(there(page), `forward to ${route}`).toBeVisible();
  }
  expect(await phone.alerts()).toEqual([]);
});

test('back and forward inside the app: a screen opened from You goes back to You', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  await openYou(phone);
  await page.getByTestId('change-price').click();
  await expect(page.getByTestId('price-limit')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('you-title')).toBeInViewport();
  await page.goForward();
  await expect(page.getByTestId('price-limit')).toBeVisible();
  await page.getByTestId('price-limit-back').click();
  await expect(page.getByTestId('you-title')).toBeInViewport();
});

test('an address that does not exist, a lunch that does not exist, and a question before its time do no harm', async ({ phone }) => {
  const { page } = phone;
  await begin(phone);
  for (const route of ['/personal/confirm', '/personal/confirm?windowKey=2020-01-01%23lunch', '/personal/confirm?windowKey=nonsense', '/personal?ask=2027-03-10%23lunch', '/personal/account?edit=nothing']) {
    await phone.open(route);
    await expect(page.getByTestId('home').or(page.getByTestId('food-limits')).first(), route).toBeVisible();
    await expect(page.getByTestId('ate-pick'), route).toHaveCount(0);
  }
  await phone.open('/personal/no-such-screen');
  await phone.shot('no-such-screen');
  await phone.open();
  await pickInFront(phone);
});

test('every control has a name and a role, and the primary ones are at least 44 by 44', async ({ phone }) => {
  test.slow();
  const nameless: string[] = [];
  const small: string[] = [];
  let seen = 0;
  await tour(phone, async (screen) => {
    for (const c of await controls(phone.page)) {
      seen += 1;
      if (!c.name) nameless.push(`${screen}: ${c.role} ${c.id}`);
      // A switch is drawn by the browser here and by iOS on a phone; the dimmed area beside a sheet has no size to speak of.
      if (c.role !== 'switch' && c.role !== 'input' && (c.w < 44 || c.h < 44)) small.push(`${screen}: ${c.id ?? c.name} ${c.w}x${c.h}`);
    }
  });
  expect(seen).toBeGreaterThan(60);
  expect(nameless).toEqual([]);
  expect([...new Set(small)].filter((s) => !s.includes('Privacy policy'))).toEqual([]);
  // Expected: 44 points to touch. Actual: 35, the height of its words (src/components/PrivacyPolicyLink.tsx).
  test.fail();
  expect([...new Set(small)]).toEqual([]);
});

for (const [width, height] of [[393, 852], [320, 568]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    test('the whole tour works, and words that do not fit are listed', async ({ phone }) => {
      test.slow();
      const found: string[] = [];
      await tour(phone, async (screen) => {
        for (const words of await clipped(phone.page)) found.push(`${screen}: ${words}`);
        await phone.shot(`${width}-${screen}`);
      });
      // Only told: a browser's letters are not those of an iPhone.
      if (found.length) console.log(`${width}x${height}\n  ${found.join('\n  ')}`);
      test.info().annotations.push({ type: 'words that do not fit', description: found.join('\n') || 'none' });
    });
  });
}

test('a screen reader is told which limits are chosen', async ({ phone }) => {
  const { page } = phone;
  await begin(phone, { food: ['pork'] });
  await openYou(phone);
  await page.getByTestId('change-limits').click();
  await expect(page.getByTestId('limit-pork')).toBeVisible();
  // Expected: checked. Actual: nothing, because react-native-web ignores `accessibilityState`. Web only: on iOS
  // React Native passes it on to VoiceOver.
  test.fail();
  await expect(page.getByTestId('limit-pork')).toHaveAttribute('aria-checked', 'true', { timeout: 2000 });
});
