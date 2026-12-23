/** Meal window, links, the placeholder dish visual, data loading and mode switch. */

import { pilotFixture } from '../__fixtures__/pilotFixture';
import { dishVisualModel } from '../components/DishVisual';
import { countryInitials, flagEmoji } from '../countries';
import { formatPrice, parsePilotData, searchDishes } from '../data';
import { appleMapsDirectionsUrl, deliverySearchUrl, takeoutUrl } from '../links';
import { currentLunchWindow, lunchSlots } from '../mealWindow';
import { readNoshMode } from '../mode';

const at = (h: number, m: number, day = 14) => new Date(2026, 11, day, h, m); // Mon 14 Dec 2026, local time

describe('lunch window', () => {
  it('uses 12:15 today before lunch, the nearest slot during lunch, and tomorrow after 3 PM', () => {
    expect(currentLunchWindow(at(9, 0))).toMatchObject({ key: '2026-12-14#lunch', day: 'mon', isToday: true, defaultMinute: 735 });
    expect(currentLunchWindow(at(12, 7)).defaultMinute).toBe(720);
    expect(currentLunchWindow(at(14, 50)).defaultMinute).toBe(870);
    expect(currentLunchWindow(at(15, 30))).toMatchObject({ key: '2026-12-15#lunch', day: 'tue', isToday: false });
    expect(currentLunchWindow(at(23, 59, 31)).key).toBe('2027-01-01#lunch');
    expect(currentLunchWindow(at(9, 0))).toMatchObject({ earliestMinute: 660, nowMinute: 540 });
    expect(currentLunchWindow(at(13, 40))).toMatchObject({ earliestMinute: 825, nowMinute: 820 });
    expect(currentLunchWindow(at(13, 50)).earliestMinute).toBe(840); // 1:45 has passed
    expect(currentLunchWindow(at(14, 50))).toMatchObject({ earliestMinute: 870, nowMinute: 890 });
    expect(currentLunchWindow(at(15, 30))).toMatchObject({ earliestMinute: 660, nowMinute: 0 });
    expect(lunchSlots(840)).toEqual([840, 855, 870]);
    expect(lunchSlots()[0]).toBe(660);
    expect(lunchSlots().at(-1)).toBe(870);
  });
});

describe('hand-off links', () => {
  it('opens Apple Maps directions to the encoded address', () => {
    expect(appleMapsDirectionsUrl('1 Example St')).toBe(
      'https://maps.apple.com/?daddr=1%20Example%20St%2C%20San%20Mateo%2C%20CA',
    );
    expect(appleMapsDirectionsUrl('5 B St, San Mateo, CA 94401')).toBe(
      'https://maps.apple.com/?daddr=5%20B%20St%2C%20San%20Mateo%2C%20CA%2094401',
    );
  });

  it('searches each delivery app for the restaurant in San Mateo', () => {
    expect(deliverySearchUrl('doordash', 'Café & Co')).toBe(
      'https://www.doordash.com/search/store/Caf%C3%A9%20%26%20Co%20San%20Mateo/',
    );
    expect(deliverySearchUrl('ubereats', 'X')).toBe('https://www.ubereats.com/search?q=X%20San%20Mateo');
    expect(deliverySearchUrl('grubhub', 'X')).toBe('https://www.grubhub.com/search?queryText=X%20San%20Mateo');
  });

  it('uses only an http(s) website for takeout', () => {
    expect(takeoutUrl('https://alpha.example/')).toBe('https://alpha.example/');
    expect(takeoutUrl(null)).toBeNull();
    expect(takeoutUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('DishVisual placeholder', () => {
  it('uses a flag where the country is known, else initials', () => {
    expect(flagEmoji('Japan')).toBe('🇯🇵');
    expect(flagEmoji('Hong Kong')).toBe('🇭🇰');
    expect(flagEmoji('Atlantis')).toBeNull();
    expect(countryInitials('United Atlantis')).toBe('UA');
    expect(dishVisualModel('Atlantis', 'main')).toMatchObject({ glyph: 'AT', isFlag: false, caption: 'Atlantis · main' });
    expect(dishVisualModel('Japan').color).toBe(dishVisualModel('Japan').color);
  });
});

describe('data', () => {
  it('treats the empty stub as missing and a bad shape as invalid', () => {
    expect(parsePilotData({})).toEqual({ ok: false, reason: 'missing' });
    expect(parsePilotData(null)).toEqual({ ok: false, reason: 'missing' });
    expect(parsePilotData({ restaurants: 'x', dishes: {}, nb: {} })).toEqual({ ok: false, reason: 'invalid' });
    expect(parsePilotData(pilotFixture).ok).toBe(true);
  });

  it('searches offered dishes, most familiar first', () => {
    expect(searchDishes(pilotFixture, '', [], 3)).toEqual([10, 17, 15]); // fam 1, then by name
    expect(searchDishes(pilotFixture, 'noodle')).toEqual([10, 11]);
    expect(searchDishes(pilotFixture, 'noodle', [10])).toEqual([11]);
  });

  it('formats menu prices as written', () => {
    expect(formatPrice('18 / 27')).toBe('$18 / 27');
    expect(formatPrice('$15.50')).toBe('$15.50');
    expect(formatPrice(null)).toBeNull();
    expect(formatPrice('$')).toBeNull();
  });

  it('tidies the marks menus put around a price', () => {
    expect(formatPrice('$ 11.11')).toBe('$11.11');
    expect(formatPrice('$11.11/+')).toBe('$11.11');
    expect(formatPrice('11,')).toBe('$11');
    expect(formatPrice('(MP)')).toBe('Market price');
    expect(formatPrice('from $1.11')).toBe('from $1.11');
  });
});

describe('mode', () => {
  it('is personal only when EXPO_PUBLIC_NOSH_MODE=personal', () => {
    expect(readNoshMode(undefined)).toBe('server');
    expect(readNoshMode('')).toBe('server');
    expect(readNoshMode(' Personal ')).toBe('personal');
    expect(readNoshMode('other')).toBe('server');
  });
});
