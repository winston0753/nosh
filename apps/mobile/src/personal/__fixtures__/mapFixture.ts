/** Invented dishes in every flavor region, enough to fill a map.  NOT the private pilot data. */

import type { RegionName } from '../map/regions';
import type { Dish, Neighbour, PilotData } from '../types';

const KINDS: readonly [RegionName, string, string][] = [
  ['Bright and sour', 'Salad', 'Greens with lime.'],
  ['Curry and comfort', 'Curry', 'Thick sauce over rice.'],
  ['Broth', 'Soup', 'Clear broth.'],
  ['Char and grill', 'Skewers', 'Charcoal skewers.'],
  ['Chile and salsa', 'Tacos', 'Corn tortillas.'],
];
const PER_KIND = 24;

/** 1 to 120: region by region, 24 each. */
export const idsIn = (region: RegionName): number[] => {
  const k = KINDS.findIndex(([r]) => r === region);
  return Array.from({ length: PER_KIND }, (_, i) => k * PER_KIND + i + 1);
};

const dishes: Record<string, Dish> = {};
const nb: Record<string, Neighbour[]> = {};
KINDS.forEach(([region, noun, desc]) => {
  idsIn(region).forEach((id, i, all) => {
    dishes[id] = {
      name: `Test ${noun} ${i}`, country: noun === 'Tacos' ? 'Mexico' : `Country ${i % 7}`, role: 'main', meal: 'either', desc,
      fam: 1 + (i % 5),
    };
    // Alike in a chain within the region, and now and then to the next region.
    nb[id] = [[all[(i + 1) % PER_KIND], 0.5, 'x'], [((id + PER_KIND - 1) % (KINDS.length * PER_KIND)) + 1, i % 6 === 0 ? 0.3 : 0.1, 'x']];
  });
});

export const mapFixture: PilotData = {
  area: 'Testville',
  built: '2026-01-01',
  restaurants: [
    {
      name: 'Everything', address: '1 Example St', cuisine: 'x', website: null, hours: { mon: [[660, 900]] },
      offers: Object.keys(dishes).map((d) => ({ d: Number(d), names: ['x'], price: '10' })),
    },
  ],
  dishes,
  nb,
};
