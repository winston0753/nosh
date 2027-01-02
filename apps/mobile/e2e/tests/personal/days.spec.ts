/** From one day to the next: another direction, and rests (D055, D062, D077). */

import { go, pickInFront } from '../../support/app';
import { at } from '../../support/clock';
import { alike, allPicks, DATA, dishId, expect, openSetUp, test, type PastLunch } from '../../support/personal';
import type { Phone } from '../../support/phone';

const MONDAY = '2027-03-01';
const WEEK = [MONDAY, '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05'];
const LOVES = [dishId('Pho bo'), dishId('Tonkotsu ramen'), dishId('Butter chicken')];
/** Close cousins, by D077's own number. */
const COUSIN = 0.3;

const eachDay = async (phone: Phone, days: readonly string[], look: (day: string) => Promise<void>) => {
  for (const day of days) {
    if (day !== days[0]) await phone.waitUntil(at(day, '11:30'));
    await expect(phone.page.getByTestId('lunch-time')).toContainText('Today');
    await look(day);
  }
};

test.describe('a week of lunches', () => {
  test.use({ now: at(MONDAY, '11:30') });

  test('the first pick is another dish at another restaurant each day, and no cousin of the day before', async ({ phone }) => {
    await openSetUp(phone, { loves: LOVES });
    const first: { dish: string; place: string }[] = [];
    await eachDay(phone, WEEK, async () => {
      first.push(await pickInFront(phone));
    });
    expect(new Set(first.map((p) => p.dish)).size).toBe(5);
    for (let i = 1; i < first.length; i += 1) {
      expect(first[i].place, `${i}: ${JSON.stringify(first)}`).not.toBe(first[i - 1].place);
      expect(alike(dishId(first[i].dish), dishId(first[i - 1].dish)), `${i}: ${JSON.stringify(first)}`).toBeLessThan(COUSIN);
    }
  });

  test('the same with Go each day', async ({ phone }) => {
    await openSetUp(phone, { loves: LOVES });
    const first: string[] = [];
    await eachDay(phone, WEEK, async () => {
      first.push((await pickInFront(phone)).dish);
      await go(phone);
    });
    expect(new Set(first).size).toBe(5);
  });

  test('with one loved dish the five days still bring five dishes', async ({ phone }) => {
    await openSetUp(phone, { loves: [dishId('Chicken teriyaki')] });
    const first: string[] = [];
    await eachDay(phone, WEEK, async () => {
      first.push((await pickInFront(phone)).dish);
    });
    expect(new Set(first).size).toBe(5);
  });

  test('with no loved dish too', async ({ phone }) => {
    await openSetUp(phone, { loves: [] });
    const first: string[] = [];
    await eachDay(phone, WEEK, async () => {
      first.push((await pickInFront(phone)).dish);
    });
    expect(new Set(first).size).toBe(5);
  });
});

test('no two of the three picks of a lunch are close cousins', async ({ phone }) => {
  await openSetUp(phone, { loves: LOVES });
  const three = (await allPicks(phone)).map((p) => dishId(p.dish));
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) expect(alike(three[a], three[b]), JSON.stringify(three)).toBeLessThan(COUSIN);
});

test('a dish eaten last week rests, also a loved one', async ({ phone }) => {
  const past: PastLunch[] = [{ date: '2027-03-08', dish: 'Pad thai', place: 'Somewhere Thai (Invented)', answer: 'ate_pick', enjoyed: true, isNew: false }];
  await openSetUp(phone, { past });
  const three = await allPicks(phone);
  expect(three[0].dish).not.toBe('Pad thai');
  expect(three[0].place).not.toBe('Somewhere Thai (Invented)');
});

test('after a lunch, the line under the name says what the dish has to do with the ones you love, and it is true', async ({ phone }) => {
  const past: PastLunch[] = [
    { date: '2027-03-04', dish: 'Margherita pizza', place: 'Placeholder Pizzeria', answer: 'ate_pick', enjoyed: null },
    { date: '2027-03-05', dish: 'Burrito', place: 'Taqueria Ficticia', answer: 'ate_pick', enjoyed: null },
  ];
  await openSetUp(phone, { loves: LOVES, past });
  for (let i = 0; i < 3; i += 1) {
    const { dish } = await pickInFront(phone);
    const words = await phone.page.getByTestId('caption').innerText();
    const named = /^(Eats like|A step from) your ([^:.]+)/.exec(words);
    const near = Math.max(...LOVES.map((id) => alike(id, dishId(dish))));
    if (named) {
      const love = LOVES.find((id) => DATA.dishes[id].name.toLowerCase() === named[2].toLowerCase());
      expect(love, words).toBeDefined();
      const like = alike(love as number, dishId(dish));
      expect(like, words).toBe(near);
      if (named[1] === 'Eats like') expect(like, words).toBeGreaterThanOrEqual(0.4);
      else expect(like, words).toBeGreaterThanOrEqual(0.2);
    } else if (words.startsWith('Something further out')) expect(near, words).toBeLessThan(0.2);
    else expect(words).toBe('One you already enjoy.');
    if (i === 0) await phone.shot('today-after-lunches');
    if (i < 2) {
      await phone.page.getByTestId('another').click();
      await expect(phone.page.getByTestId('today-layer').getByTestId('title')).not.toContainText(dish);
    }
  }
});

test.describe('at the weekend', () => {
  test.use({ now: at('2027-03-13', '11:30') });
  test('there is a pick too', async ({ phone }) => {
    await openSetUp(phone);
    await pickInFront(phone);
  });
});
