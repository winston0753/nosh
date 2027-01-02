/** Where lunch is (D069, D070, D071): by hand, by the phone, and nothing exact kept. */

import { go, pickInFront } from '../../support/app';
import { at, TUESDAY } from '../../support/clock';
import { allPicks, another, AREAS, DATA, expect, openSetUp, openTab, placeNamed, settingsOf, stored, test, withData } from '../../support/personal';
import type { Phone } from '../../support/phone';

const areaOf = (place: string) => placeNamed(place).area;
const BY_THAI = { latitude: 37.5656, longitude: -122.3261, accuracy: 20 };
const IN_BURLINGAME = { latitude: 37.5938, longitude: -122.3438, accuracy: 20 };

const km = (a: readonly number[], b: readonly number[]) =>
  Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos((b[0] * Math.PI) / 180));
/** D070: the straight line × 1.3 at 4.8 km an hour, rounded up. */
const minutes = (from: { latitude: number; longitude: number }, place: string) =>
  Math.max(1, Math.ceil(((km([from.latitude, from.longitude], placeNamed(place).at) * 1.3) / 4.8) * 60));

const chooseArea = async ({ page }: Phone, id: string) => {
  await page.getByTestId('change-area').click();
  await page.getByTestId(`area-${id}`).click();
  await expect(page.getByTestId(`area-${id}`)).toHaveCount(0);
};

/** Every value the phone keeps, in every storage a page has. */
async function kept(phone: Phone): Promise<[string, unknown][]> {
  const all = await phone.page.evaluate(async () => {
    const databases = await indexedDB.databases();
    return { ...localStorage, ...Object.fromEntries(Object.entries(sessionStorage).map(([k, v]) => [`session ${k}`, v])), databases: JSON.stringify(databases), cookies: document.cookie };
  });
  const out: [string, unknown][] = [];
  const walk = (where: string, value: unknown) => {
    if (Array.isArray(value)) value.forEach((v, i) => walk(`${where}[${i}]`, v));
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(`${where}.${k}`, v);
    else out.push([where, value]);
  };
  for (const [key, text] of Object.entries(all) as [string, string][]) {
    let value: unknown = text;
    try {
      value = JSON.parse(text);
    } catch {
      // plain text
    }
    walk(key, value);
  }
  return out;
}

/** No position and no distance in anything kept (D069, D070). */
async function nothingExact(phone: Phone) {
  const values = await kept(phone);
  expect(values.length).toBeGreaterThan(3);
  for (const [where, value] of values) {
    expect(where).not.toMatch(/latitude|longitude|coord|position|distance|\bkm\b|walk|meters|accuracy/i);
    if (typeof value === 'number') expect(Number.isInteger(value), `${where} = ${value}`).toBe(true);
    if (typeof value === 'string') {
      expect(value.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, ''), where).not.toMatch(/-?\d{2,3}\.\d{3,}/); // 37.5656, -122.3261
      expect(value, where).not.toMatch(/\bwalk\b|\bkm\b|\bmiles?\b|\bmi away\b|latitude|longitude/i);
    }
  }
}

test('the area is changed in You, and Today picks from the new one', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  expect(areaOf((await pickInFront(phone)).place)).toBe('san-mateo-downtown');
  await openTab(phone, 'You');
  await expect(page.getByTestId('area-name')).toHaveText('Downtown San Mateo');
  await page.getByTestId('change-area').click();
  const listed = await page.locator('[data-testid^="area-"][role="button"]').evaluateAll((all) => all.map((e) => e.getAttribute('data-testid')));
  expect(listed.filter((id) => id !== 'area-pill').sort()).toEqual(AREAS.map((a) => `area-${a}`).sort());
  await phone.shot('you-area');
  await page.getByTestId('area-burlingame-millbrae').click();
  await expect(page.getByTestId('area-name')).toHaveText('Burlingame and Millbrae');
  await openTab(phone, 'Today');
  for (const { place } of await allPicks(phone)) expect(areaOf(place)).toBe('burlingame-millbrae');
  await phone.open();
  await openTab(phone, 'You');
  await expect(page.getByTestId('area-name')).toHaveText('Burlingame and Millbrae');
});

test('a move starts a fresh three, and the passes of the first area are still there on return', async ({ phone }) => {
  await openSetUp(phone);
  await another(phone);
  const second = await pickInFront(phone);
  await openTab(phone, 'You');
  await chooseArea(phone, 'burlingame-millbrae');
  await openTab(phone, 'Today');
  expect(await allPicks(phone)).toHaveLength(3);
  await openTab(phone, 'You');
  await chooseArea(phone, 'san-mateo-downtown');
  await openTab(phone, 'Today');
  await expect.poll(() => pickInFront(phone)).toEqual(second);
});

test('a lunch already chosen stays when the area changes', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { dish, place } = await pickInFront(phone);
  await go(phone);
  await openTab(phone, 'You');
  await chooseArea(phone, 'daly-city');
  await openTab(phone, 'Today');
  await expect(page.getByTestId('today-layer')).toContainText(`${dish} at ${place}`);
  await page.getByTestId('dine-in').click();
  await expect.poll(() => phone.opened[0]).toContain(encodeURIComponent('San Mateo, CA'));
});

test('the address of a pick elsewhere names its own city', async ({ phone }) => {
  await openSetUp(phone, { area: 'daly-city' });
  await pickInFront(phone);
  await go(phone);
  await phone.page.getByTestId('dine-in').click();
  await expect.poll(() => phone.opened[0]).toContain(encodeURIComponent('Daly City, CA'));
});

test('an independent place comes before a chain with the same dish (D071)', async ({ phone }) => {
  await withData(phone, (data) => {
    const chain = data.restaurants.find((r) => r.name === 'Example Burger Chain')!;
    data.restaurants = [chain, { ...chain, name: 'Zzz Independent', address: '1 Other St', chain: undefined }];
  });
  await openSetUp(phone, { loves: [147] });
  expect((await pickInFront(phone)).place).toBe('Zzz Independent');
});

test('location refused in You: an alert, a way to the settings, and the area stays', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await openTab(phone, 'You');
  await page.getByTestId('change-area').click();
  await page.getByTestId('area-follow').click();
  // That the button opens iOS Settings cannot be seen here: expo-linking refuses it on the web.
  const alert = await phone.answerAlert('Location is off for Nosh', 'Open Settings');
  expect(alert.buttons.map((b) => b.text)).toEqual(['Not now', 'Open Settings']);
  await expect(page.getByRole('switch', { name: 'Use my location' })).not.toBeChecked();
  expect((await settingsOf(phone)).area).toEqual({ id: 'san-mateo-downtown', follow: false });
});

test('location taken away later: the last area stays, and You says so', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { area: 'burlingame-millbrae', follow: true });
  const { place } = await pickInFront(phone);
  expect(areaOf(place)).toBe('burlingame-millbrae');
  await expect(page.getByTestId('pick-info')).not.toContainText('walk');
  await openTab(phone, 'You');
  await expect(page.getByText('Location is off for Nosh in iOS Settings, so this no longer follows you.')).toBeVisible();
  await expect(page.getByTestId('area-name')).toHaveText('Burlingame and Millbrae');
});

test.describe('with the phone’s location', () => {
  test.use({ permissions: ['geolocation'], geolocation: BY_THAI });

  test('the switch in You follows the phone, and can be turned off again', async ({ phone }) => {
    const { page } = phone;
    await page.context().setGeolocation(IN_BURLINGAME);
    await openSetUp(phone);
    await openTab(phone, 'You');
    await page.getByTestId('change-area').click();
    await page.getByTestId('area-follow').click();
    await expect(page.getByRole('switch', { name: 'Use my location' })).toBeChecked();
    await phone.shot('you-area-follow');
    await page.getByRole('button', { name: 'Close' }).last().click();
    await expect(page.getByTestId('area-name')).toHaveText('Burlingame and Millbrae, from your location');
    await page.getByTestId('change-area').click();
    await page.getByTestId('area-follow').click();
    await expect(page.getByRole('switch', { name: 'Use my location' })).not.toBeChecked();
    expect((await settingsOf(phone)).area).toEqual({ id: 'burlingame-millbrae', follow: false });
  });

  test('each pick says the walk, worked out as D070 says, and is in the area or within 2 km', async ({ phone }) => {
    const { page } = phone;
    await openSetUp(phone, { follow: true });
    await expect(page.getByTestId('pick-info')).toContainText('walk');
    await phone.shot('today-walk');
    for (let i = 0; i < 3; i += 1) {
      const { place } = await pickInFront(phone);
      const far = minutes(BY_THAI, place);
      if (far <= 30) await expect(page.getByTestId('pick-info')).toHaveAccessibleName(new RegExp(`\\b${far} min walk`));
      expect(areaOf(place) === 'san-mateo-downtown' || km([BY_THAI.latitude, BY_THAI.longitude], placeNamed(place).at) <= 2).toBe(true);
      if (i === 0) {
        await page.getByTestId('pick-info').click();
        await expect(page.getByText(`About a ${far} minute walk`)).toBeVisible();
        await phone.shot('pick-details-walk');
        await page.getByRole('button', { name: 'Close' }).last().click();
      }
      if (i < 2) await another(phone);
    }
  });

  test('of two places with the same dish, the one within a walk leads', async ({ phone }) => {
    await withData(phone, (data) => {
      const thai = data.restaurants.find((r) => r.name === 'Somewhere Thai (Invented)')!;
      const here = [BY_THAI.latitude, BY_THAI.longitude] as [number, number];
      data.restaurants = [
        { ...thai, name: 'A Long Way', address: '1 Far St', at: [here[0] + 0.016, here[1]] }, // 1.8 km
        { ...thai, name: 'Beside You', address: '2 Near St', at: here },
      ];
    });
    await openSetUp(phone, { follow: true });
    await expect(phone.page.getByTestId('pick-info')).toContainText('1 min walk');
    expect((await pickInFront(phone)).place).toContain('Beside You');
  });

  test('nothing exact is kept: no position and no distance, through a whole lunch', async ({ phone }) => {
    const { page } = phone;
    await openSetUp(phone, { follow: true, nudge: '11:45' });
    await expect(page.getByTestId('pick-info')).toContainText('walk');
    await another(phone);
    await expect(page.getByTestId('pick-info')).toContainText('walk');
    await go(phone);
    await page.getByTestId('dine-in').click();
    await openTab(phone, 'Map');
    await openTab(phone, 'You');
    await expect.poll(async () => (await phone.notifications()).length).toBeGreaterThan(1);
    await nothingExact(phone);
    await phone.waitUntil(at(TUESDAY, '15:01'));
    await openTab(phone, 'Today');
    await page.getByTestId('pending-banner').click();
    await phone.wait(1);
    await page.getByTestId('ate-pick').click();
    await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
    await nothingExact(phone);
    expect(Object.keys(await stored(phone)).filter((k) => k.startsWith('nosh.'))).not.toEqual([]);
    for (const url of phone.opened) expect(url).not.toContain('37.5');
  });

  test('tomorrow’s pick has no walking time', async ({ phone }) => {
    await openSetUp(phone, { follow: true });
    await expect(phone.page.getByTestId('pick-info')).toContainText('walk');
    await phone.waitUntil(at(TUESDAY, '15:01'));
    await expect(phone.page.getByTestId('lunch-time')).toContainText('Tomorrow');
    await expect(phone.page.getByTestId('pick-info')).not.toContainText('walk');
  });

  test('opened somewhere else, picks move along and one line says so', async ({ phone }) => {
    const { page } = phone;
    await openSetUp(phone, { follow: true });
    await pickInFront(phone);
    await page.context().setGeolocation(IN_BURLINGAME);
    await phone.open();
    await expect(page.getByTestId('area-pill')).toContainText('Picks are from Burlingame and Millbrae');
    expect(areaOf((await pickInFront(phone)).place)).toBe('burlingame-millbrae');
    await phone.shot('today-moved');
    await page.getByTestId('area-pill').click();
    await expect(page.getByText('Where you eat lunch').last()).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).last().click();
    await expect(page.getByTestId('area-pill')).toHaveCount(0);
  });

  test('opened somewhere without dishes, the last area stays and the line says why', async ({ phone }) => {
    const { page } = phone;
    await page.context().setGeolocation({ latitude: 37.8044, longitude: -122.2712, accuracy: 20 });
    await openSetUp(phone, { follow: true });
    await expect(page.getByTestId('area-pill')).toHaveAccessibleName(/^No dishes in .+ yet\. Picks are from Downtown San Mateo$/);
    expect(DATA.restaurants.find((r) => r.area === 'oakland-downtown')).toBeUndefined();
    await openTab(phone, 'You');
    await expect(page.getByText(/^No dishes in .+ yet\.$/)).toBeVisible();
  });
});
