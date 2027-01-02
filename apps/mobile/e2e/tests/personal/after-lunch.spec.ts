/** After lunch (D037, D038, D073, D075, D077): what is asked, when, and what an answer changes. */

import { answerLunch, go, pickInFront } from '../../support/app';
import { at, TUESDAY, WEDNESDAY } from '../../support/clock';
import { eventsLike, eventsOf, expect, openSetUp, openTab, placeNamed, test, TODAY_WINDOW, windowOf, type PastLunch } from '../../support/personal';
import type { Phone } from '../../support/phone';

const checkIns = async (phone: Phone) => (await phone.notifications()).filter((n) => n.identifier.startsWith('nosh-ate-'));
/** Went for Pad thai at Somewhere Thai (Invented), and back. */
const back = async (phone: Phone) => {
  await go(phone);
  await phone.page.getByTestId('did-you-eat').click();
  await expect(phone.page.getByTestId('question')).toHaveText(/Did you\s*eat it\?/);
};
const yesterday: PastLunch = { date: '2027-03-08', dish: 'Pad kra pao', place: 'Somewhere Thai (Invented)' };

test('the check-in comes an hour after the time chosen, and asks about the dish', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { allowed: true }); // with the nudge off: it has its own switch
  await page.getByTestId('lunch-time').click();
  await page.getByTestId('slot-780').click();
  await go(phone);
  await expect.poll(async () => (await checkIns(phone)).length).toBe(1);
  const [n] = await checkIns(phone);
  expect(n.when).toBe(`${TUESDAY} 14:00`);
  expect(n.content.title).toBe('How was lunch?');
  expect(n.content.body).toBe('Did you eat the pad thai? Tap to tell Nosh.');
});

test('the check-in is there from the slide on, and Undo takes it back', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { allowed: true });
  await pickInFront(phone);
  await page.getByTestId('go').click();
  await expect.poll(async () => (await checkIns(phone)).length).toBe(1);
  await page.getByTestId('undo-go').click();
  await expect.poll(async () => (await checkIns(phone)).length).toBe(0);
});

test('an answer takes the check-in away', async ({ phone }) => {
  await openSetUp(phone, { allowed: true });
  await back(phone);
  await expect.poll(async () => (await checkIns(phone)).length).toBe(1);
  await answerLunch(phone, 'ate-pick');
  await expect.poll(async () => (await checkIns(phone)).length).toBe(0);
});

test('with its switch off there is no check-in, and without permission Nosh does not ask for one', async ({ phone }) => {
  await openSetUp(phone, { allowed: true, askAfter: false });
  await go(phone);
  await phone.wait(5);
  expect(await checkIns(phone)).toEqual([]);
  await openTab(phone, 'You');
  await phone.page.getByTestId('ask-after').click();
  await expect.poll(async () => (await checkIns(phone)).length).toBe(1);
});

test('without permission a Go brings no notification and no question from iOS', async ({ phone }) => {
  await openSetUp(phone);
  await go(phone);
  await phone.wait(5);
  expect(await phone.notifications()).toEqual([]);
  expect(await phone.page.evaluate(() => localStorage.getItem('e2e.notifications.permission'))).toBeNull();
});

test('ate it, enjoyed it: recorded once, said back, and in You', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { loves: [16] });
  const { dish, place } = await pickInFront(phone);
  await back(phone);
  await expect(page.getByTestId('ask-what')).toContainText(`${dish}, today at ${place}`);
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('question')).toHaveText(/Did you\s*enjoy it\?/);
  await answerLunch(phone, 'enjoy-yes');
  await expect(page.getByTestId('payoff-title')).toBeInViewport();
  const isNew = dish !== 'Tonkotsu ramen';
  await expect(page.getByTestId('payoff-title')).toHaveText(isNew ? 'New to you!' : 'Good lunch');
  await expect(page.getByTestId('payoff-dishes')).toHaveAccessibleName(isNew ? '2 dishes tried' : '1 dish tried');
  await expect(page.getByTestId('payoff-next')).toContainText('Your next pick appears after 3 PM.');
  expect(await eventsLike(phone, { type: 'confirm' })).toMatchObject([{ outcome: 'ate_pick', dishName: dish, restaurant: place, isNew, firstPick: true }]);
  expect(await eventsLike(phone, { type: 'enjoy' })).toMatchObject([{ enjoyed: true }]);
  await page.getByTestId('to-today').click();
  await expect(page.getByTestId('logged')).toContainText(`Logged: ${dish} at ${place}.`);
  await phone.shot('today-logged');
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('1 lunch so far');
  await expect(page.getByTestId('you-counts')).toHaveText(new RegExp(isNew ? '^2 dishes tried' : '^1 dish tried'));
  await expect(page.getByTestId('you-layer')).toContainText('Enjoyed');
  await expect(page.getByTestId('loved-list')).toContainText(dish);
});

test('something else from the menu: the restaurant’s other dishes are listed, and the one eaten counts', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  const { dish, place } = await pickInFront(phone);
  await back(phone);
  await answerLunch(phone, 'ate-other');
  await expect(page.getByTestId('other-panel')).toContainText(`Also at ${place}`);
  await phone.shot('after-lunch-other');
  const offered = await page.locator('[data-testid^="other-"][role="button"]').evaluateAll((all) => all.map((e) => e.getAttribute('data-testid') as string));
  const others = placeNamed(place).offers.map((o) => o.d).filter((d) => d !== 31);
  expect(offered.filter((id) => /\d$/.test(id)).sort()).toEqual(others.map((d) => `other-${d}`).sort());
  await page.getByTestId('other-back').click();
  await expect(page.getByTestId('ate-pick')).toBeInViewport();
  await answerLunch(phone, 'ate-other');
  await answerLunch(phone, 'other-628');
  await answerLunch(phone, 'enjoy-no');
  await expect(page.getByTestId('payoff-title')).toHaveText('Now you know');
  expect(await eventsLike(phone, { type: 'confirm' })).toMatchObject([{ outcome: 'ate_other', dishId: 628, dishName: 'Yellow curry', restaurant: place, isNew: true, firstPick: false }]);
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-layer')).toContainText('Instead of the pick');
  await expect(page.getByTestId('you-layer')).toContainText('Not for me');
  await expect(page.getByTestId('loved-list')).not.toContainText('Yellow curry');
  await expect(page.getByTestId('loved-list')).toContainText(dish);
});

test('something else in the user’s own words: counted once, with no country', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await back(phone);
  await answerLunch(phone, 'ate-other');
  await expect(page.getByTestId('other-save')).toBeDisabled();
  await page.getByTestId('other-type').fill('   ');
  await expect(page.getByTestId('other-save')).toBeDisabled();
  await page.getByTestId('other-type').fill('  Grandma’s <b>stew</b> & rice ');
  await answerLunch(phone, 'other-save');
  await answerLunch(phone, 'enjoy-yes');
  await expect(page.getByTestId('payoff-dishes')).toHaveAccessibleName('2 dishes tried');
  await expect(page.getByTestId('payoff-countries')).toHaveAccessibleName('1 country');
  await phone.shot('after-lunch-typed-done');
  expect(await eventsLike(phone, { type: 'confirm' })).toMatchObject([{ outcome: 'ate_other', dishId: null, dishName: 'Grandma’s <b>stew</b> & rice', isNew: true }]);
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-layer')).toContainText('Grandma’s <b>stew</b> & rice');
  await expect(page.getByTestId('you-counts')).toContainText('2 dishes tried · 1 country · 1 restaurant');
});

test('a typed name that Nosh knows is that dish', async ({ phone }) => {
  await openSetUp(phone);
  await back(phone);
  await answerLunch(phone, 'ate-other');
  await phone.page.getByTestId('other-type').fill('  yellow   CURRY ');
  await answerLunch(phone, 'other-save');
  await expect(phone.page.getByTestId('enjoy-yes')).toBeInViewport();
  expect(await eventsLike(phone, { type: 'confirm' })).toMatchObject([{ dishId: 628, dishName: 'Yellow curry' }]);
});

test('didn’t go: nothing counts, and nothing is held against the dish', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await back(phone);
  await answerLunch(phone, 'didnt-go');
  await expect(page.getByTestId('question')).toHaveText(/No\s*worries\./);
  await expect(page.getByTestId('today-layer')).toContainText('Nothing counts against pad thai.');
  await phone.shot('after-lunch-didnt');
  await page.getByTestId('to-today').click();
  await expect(page.getByTestId('logged')).toHaveText('Logged: you didn’t go this time.');
  await expect(page.getByTestId('did-you-enjoy')).toHaveCount(0);
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('No lunches yet');
  await expect(page.getByTestId('loved-list')).toContainText('Pad thai');
});

test('"Did you enjoy it?" can be skipped: eaten, not loved', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { loves: [16], past: [] });
  const { dish } = await pickInFront(phone);
  await back(phone);
  await answerLunch(phone, 'ate-pick');
  await answerLunch(phone, 'enjoy-skip');
  await expect(page.getByTestId('payoff-title')).toBeInViewport();
  expect(await eventsLike(phone, { type: 'enjoy' })).toMatchObject([{ enjoyed: null }]);
  await openTab(phone, 'You');
  await expect(page.getByTestId('you-title')).toHaveText('1 lunch so far');
  await expect(page.getByTestId('you-layer').getByText('Enjoyed', { exact: true })).toHaveCount(0);
  if (dish !== 'Tonkotsu ramen') await expect(page.getByTestId('loved-list')).not.toContainText(dish);
});

test('the second half of a double tap does not answer the next question', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await back(phone);
  await phone.wait(1);
  await page.getByTestId('ate-pick').dblclick();
  await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
  await phone.still();
  expect(await eventsLike(phone, { type: 'confirm' })).toHaveLength(1);
  expect(await eventsLike(phone, { type: 'enjoy' })).toEqual([]);
});

test('answers are final: a reopened lunch does not ask again, also after a restart', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await back(phone);
  await answerLunch(phone, 'ate-pick');
  await answerLunch(phone, 'enjoy-yes');
  await page.getByTestId('to-today').click();
  await phone.open();
  await expect(page.getByTestId('logged')).toBeVisible();
  await expect(page.getByTestId('did-you-eat')).toHaveCount(0);
  await phone.open(`/personal/confirm?windowKey=${encodeURIComponent(TODAY_WINDOW)}`);
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('ate-pick')).toHaveCount(0);
  expect(await eventsLike(phone, { type: 'confirm' })).toHaveLength(1);
});

test('tomorrow’s lunch cannot be answered this evening, by button, pill or link; after midnight it can', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await phone.waitUntil(at(TUESDAY, '19:00'));
  await expect(page.getByTestId('lunch-time')).toContainText('Tomorrow');
  const { dish } = await pickInFront(phone);
  await go(phone);
  await expect(page.getByTestId('tell-when')).toHaveText('Tomorrow, after lunch, tell Nosh how it went.');
  await expect(page.getByTestId('did-you-eat')).toHaveCount(0);
  await expect(page.getByTestId('pending-banner')).toHaveCount(0);
  await phone.open(`/personal/confirm?windowKey=${encodeURIComponent(windowOf(WEDNESDAY))}`);
  await expect(page.getByTestId('today-layer')).toContainText('Set for tomorrow');
  await expect(page.getByTestId('ate-pick')).toHaveCount(0);
  await phone.waitUntil(at(WEDNESDAY, '00:01'));
  await expect(page.getByTestId('today-layer')).toContainText('On your way');
  await page.getByTestId('did-you-eat').click();
  await expect(page.getByTestId('ask-what')).toContainText(`${dish}, today`);
  await answerLunch(phone, 'ate-pick');
  await expect.poll(async () => (await eventsLike(phone, { type: 'confirm' })).map((e) => e.windowKey)).toEqual([windowOf(WEDNESDAY)]);
});

test('an open question closes at 3 PM, saves nothing, and keeps what was typed', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await back(phone);
  await answerLunch(phone, 'ate-other');
  await page.getByTestId('other-type').fill('Birria');
  await phone.waitUntil(at(TUESDAY, '15:00'));
  await expect(page.getByTestId('other-panel')).toHaveCount(0);
  await expect(page.getByTestId('pending-banner')).toBeVisible();
  expect(await eventsLike(phone, { type: 'confirm' })).toEqual([]);
  await page.getByTestId('pending-banner').click();
  await expect(page.getByTestId('other-type')).toHaveValue('Birria');
});

test('an open question closes at midnight too; the enjoy question is then offered on its own', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await go(phone);
  await phone.waitUntil(at(TUESDAY, '23:50'));
  await page.getByTestId('pending-banner').click();
  await answerLunch(phone, 'ate-pick');
  await expect(page.getByTestId('enjoy-yes')).toBeInViewport();
  await phone.waitUntil(at(WEDNESDAY, '00:00'));
  await expect(page.getByTestId('enjoy-yes')).toHaveCount(0);
  expect(await eventsLike(phone, { type: 'enjoy' })).toEqual([]);
  await expect(page.getByTestId('pending-banner')).toHaveAccessibleName('Yesterday: did you enjoy the pad thai?');
  await phone.shot('today-enjoy-pill');
  await page.getByTestId('pending-banner').click();
  await answerLunch(phone, 'enjoy-yes');
  await expect.poll(async () => (await eventsLike(phone, { type: 'enjoy' })).length).toBe(1);
  await expect(page.getByTestId('pending-banner')).toHaveCount(0);
});

test('yesterday’s lunch without an answer is offered on Today', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone, { past: [yesterday] });
  await expect(page.getByTestId('pending-banner')).toHaveAccessibleName('Yesterday: did you eat the pad kra pao?');
  await pickInFront(phone);
  await phone.shot('today-pending');
  await page.getByTestId('pending-banner').click();
  await expect(page.getByTestId('ask-what')).toContainText('Pad kra pao, yesterday at Somewhere Thai (Invented)');
  await answerLunch(phone, 'ate-pick');
  await answerLunch(phone, 'enjoy-yes');
  await expect(page.getByTestId('to-today')).toContainText('Today’s pick');
  await page.getByTestId('to-today').click();
  await pickInFront(phone); // today's lunch is still to be chosen
  await expect(page.getByTestId('pending-banner')).toHaveCount(0);
});

test('a lunch of seven days ago is still offered', async ({ phone }) => {
  await openSetUp(phone, { past: [{ ...yesterday, date: '2027-03-02' }] });
  await expect(phone.page.getByTestId('pending-banner')).toHaveAccessibleName('Mar 2: did you eat the pad kra pao?');
});

test('after that it is left alone', async ({ phone }) => {
  await openSetUp(phone, { past: [{ ...yesterday, date: '2027-03-01' }] });
  await pickInFront(phone);
  await expect(phone.page.getByTestId('pending-banner')).toHaveCount(0); // eight days ago
});

test('going to another tab closes the question and records nothing', async ({ phone }) => {
  const { page } = phone;
  await openSetUp(phone);
  await back(phone);
  await openTab(phone, 'Map');
  await openTab(phone, 'Today');
  await expect(page.getByTestId('did-you-eat')).toBeVisible();
  await expect(page.getByTestId('question')).toHaveCount(0);
  expect((await eventsOf(phone)).map((e) => e.action)).toEqual(['go']);
});
