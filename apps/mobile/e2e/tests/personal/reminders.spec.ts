/** The lunch nudge (D051, D052, D055, D073), by the list of what is scheduled. */

import { go, pickInFront } from '../../support/app';
import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { DATA, expect, offerOf, openSetUp, openTab, placeNamed, settingsOf, test, TODAY_WINDOW } from '../../support/personal';
import type { Phone } from '../../support/phone';

const nudges = async (phone: Phone) => (await phone.notifications()).filter((n) => n.identifier.startsWith('nosh-lunch-'));
const whens = async (phone: Phone) => (await nudges(phone)).map((n) => n.when);
/** "Larb at New Thai Elephant, open till 3 PM. ..." */
const named = (body: string) => /^(.+?) at (.+), open till (\d+:\d\d [AP]M)\. Open Nosh and slide to go\.$/.exec(body) as RegExpExecArray;
const FIVE = ['2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12'];

test('the next five weekdays at the time chosen, never at the weekend', async ({ phone }) => {
  await openSetUp(phone, { nudge: '11:45' });
  // The fifth is after the change to summer time on 14 March, still at 11:45 by the phone's clock.
  await expect.poll(() => whens(phone)).toEqual([...FIVE, '2027-03-15'].map((d) => `${d} 11:45`));
});

test('each one asks about the dish’s country, then names dish, restaurant and closing time', async ({ phone }) => {
  await openSetUp(phone, { nudge: '11:45', loves: [31, 16, 60] });
  await expect.poll(async () => (await nudges(phone)).length).toBe(5);
  const dishes: string[] = [];
  for (const n of await nudges(phone)) {
    expect(n.content.title).toMatch(/^Feeling .+ today\?$/);
    const [, dish, place, till] = named(n.content.body as string);
    dishes.push(dish);
    expect(offerOf(place, dish)).toBeTruthy();
    const day = new Date(n.at).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Los_Angeles' }).toLowerCase();
    const close = placeNamed(place).hours[day][0][1];
    expect(till).toBe(`${Math.floor(close / 60) - 12}:${String(close % 60).padStart(2, '0')} PM`);
    expect(n.content.body).not.toMatch(/walk|mi away|\$/);
  }
  expect(new Set(dishes).size).toBe(5);
});

test('the pick it named is the one on Today, when it comes and when it is tapped', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { nudge: '11:45' });
  await pickInFront(phone);
  await expect.poll(async () => (await nudges(phone)).length).toBe(5);
  await phone.waitUntil(at(WEDNESDAY, '11:40')); // the phone lay there since yesterday
  const next = (await nudges(phone)).find((n) => n.when === `${WEDNESDAY} 11:45`)!;
  const [, dish, place] = named(next.content.body as string);
  await openTab(phone, 'You');
  await phone.waitUntil(at(WEDNESDAY, '11:46'));
  await phone.tapNotification(next.identifier);
  await expect(page.getByTestId('today-words')).toBeInViewport();
  expect(await pickInFront(phone)).toEqual({ dish, place });
});

test('opened for the first time on a later day, the app shows the dish that was named', async ({ phone }) => {
  await openSetUp(phone, { nudge: '11:45' });
  await pickInFront(phone);
  await expect.poll(async () => (await nudges(phone)).length).toBe(5);
  const thursday = (await nudges(phone))[2];
  const [, dish, place] = named(thursday.content.body as string);
  // The app is closed until then.
  await phone.page.clock.setSystemTime(at('2027-03-11', '11:50'));
  await phone.open();
  expect(await pickInFront(phone)).toEqual({ dish, place });
});

test('another time in You moves them all', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { nudge: '11:45' });
  await expect.poll(async () => (await whens(phone))[0]).toBe(`${TUESDAY} 11:45`);
  await openTab(phone, 'You');
  await page.getByLabel('15 minutes later').click();
  await expect.poll(async () => (await settingsOf(phone)).reminder.hour).toBe(12);
  await expect.poll(() => whens(phone)).toEqual([...FIVE, '2027-03-15'].map((d) => `${d} 12:00`));
  await page.getByLabel('15 minutes earlier').click();
  await expect.poll(async () => (await settingsOf(phone)).reminder.minute).toBe(45);
  await page.getByLabel('15 minutes earlier').click();
  // 11:30 has come, so today's is not sent any more.
  await expect.poll(() => whens(phone)).toEqual([...FIVE.slice(1), '2027-03-15', '2027-03-16'].map((d) => `${d} 11:30`));
});

test('switched off in You, none is left; switched on again, they are back', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { nudge: '11:45' });
  await expect.poll(async () => (await nudges(phone)).length).toBe(5);
  await openTab(phone, 'You');
  const nudge = page.getByRole('switch', { name: 'Lunch nudge on weekdays' });
  await nudge.click();
  await expect.poll(async () => (await nudges(phone)).length).toBe(0);
  await expect(nudge).not.toBeChecked();
  await nudge.click();
  await expect.poll(async () => (await nudges(phone)).length).toBe(5);
});

test('switched on in You but refused by iOS: an alert, and the switch goes back', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await phone.answerNotificationsWith('denied');
  await openTab(phone, 'You');
  const nudge = page.getByRole('switch', { name: 'Lunch nudge on weekdays' });
  await nudge.click();
  expect((await phone.answerAlert('Notifications are off')).message).toContain('iOS Settings');
  await expect(nudge).not.toBeChecked();
  expect((await settingsOf(phone)).reminder.enabled).toBe(false);
  expect(await phone.notifications()).toEqual([]);
});

test('none for a lunch already answered: after Go, and after Not today', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { nudge: '11:45', askAfter: false });
  await expect.poll(async () => (await whens(phone))[0]).toBe(`${TUESDAY} 11:45`);
  await page.getByTestId('not-today').click();
  await expect.poll(async () => (await whens(phone))[0]).toBe(`${WEDNESDAY} 11:45`);
  await page.getByTestId('undo-not-today').click();
  await expect.poll(async () => (await whens(phone))[0]).toBe(`${TUESDAY} 11:45`);
  await go(phone);
  await expect.poll(async () => (await whens(phone))[0]).toBe(`${WEDNESDAY} 11:45`);
  expect(await whens(phone)).toHaveLength(5);
});

test('after a pass it names the pick now in front', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { nudge: '11:45' });
  const first = await pickInFront(phone);
  await expect.poll(async () => named((await nudges(phone))[0]?.content.body ?? '')?.[1]).toBe(first.dish);
  await page.getByTestId('another').click();
  await expect(page.getByTestId('today-layer').getByTestId('title')).not.toContainText(first.dish);
  const second = await pickInFront(phone);
  await expect.poll(async () => named((await nudges(phone))[0]?.content.body ?? '')?.[1]).toBe(second.dish);
  expect((await nudges(phone))[0].identifier).toBe(`nosh-lunch-${TODAY_WINDOW.slice(0, 10)}`);
});

test('the limits hold for the reminders too', async ({ phone }) => {
  await openSetUp(phone, { nudge: '11:45', limits: { food: ['pork', 'shellfish'], price: 15 } });
  await expect.poll(async () => (await nudges(phone)).length).toBeGreaterThan(3);
  for (const n of await nudges(phone)) {
    const [, dish, place] = named(n.content.body as string);
    const offer = offerOf(place, dish);
    expect(Number(offer.price)).toBeLessThanOrEqual(15);
    expect(DATA.dishes[offer.d].no).not.toContain('pork');
    expect(DATA.dishes[offer.d].no).not.toContain('shellfish');
  }
});
