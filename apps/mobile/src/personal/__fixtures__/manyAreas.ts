/**
 * Invented data at the top of the size expected for the whole Bay Area (D071), for
 * checking speed and names that repeat.  The same numbers always give the same data.
 */

import { AREAS, FIRST_AREA } from '../area/areas';
import type { Neighbour, PilotData, Restaurant } from '../types';

export interface Size {
  restaurants: number;
  areas: number;
  dishes: number;
  neighbours: number;
}

/** The top of the expected size. */
export const WHOLE_BAY: Size = { restaurants: 4000, areas: 75, dishes: 2500, neighbours: 40 };

const COUNTRIES = ['Japan', 'Mexico', 'Italy', 'Thailand', 'India', 'China', 'Vietnam', 'United States', 'South Korea', 'France'];
/** One of each region's words, so that the map has towns everywhere. */
const KINDS = ['noodle soup', 'curry', 'salad', 'grill', 'spicy rice', 'sandwich', 'stew', 'roll', 'plate', 'bowl'];
const CHAINS = 12;

export function manyAreas({ restaurants, areas, dishes, neighbours }: Size = WHOLE_BAY): PilotData {
  let seed = 20261225;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const upTo = (n: number) => Math.floor(random() * n);

  const ids = Array.from({ length: dishes }, (_, i) => i * 4 + 1); // with gaps, as in the catalog
  const data: PilotData = { area: 'Bay Area', built: '2026-12-25', restaurants: [], dishes: {}, nb: {} };
  ids.forEach((id, i) => {
    data.dishes[id] = {
      name: `Dish ${id} ${KINDS[i % KINDS.length]}`,
      country: COUNTRIES[upTo(COUNTRIES.length)],
      role: i % 2 ? 'main' : ['main', 'small plate', 'dessert', 'side'][upTo(4)],
      meal: i % 9 ? 'either' : 'dinner',
      desc: `An invented ${KINDS[upTo(KINDS.length)]} with a sauce, herbs and something crisp on top.`,
      fam: 1 + upTo(5),
    };
    const near = new Set<number>();
    while (near.size < Math.min(neighbours, dishes - 1)) {
      const other = ids[upTo(dishes)];
      if (other !== id) near.add(other);
    }
    data.nb[id] = [...near].map((other, k): Neighbour => [other, Math.round((0.6 - k * 0.012) * 1000) / 1000, 'garlic, rice, scallion']);
  });

  const used = [...AREAS].sort((a, b) => Number(b.id === FIRST_AREA) - Number(a.id === FIRST_AREA)).slice(0, areas);
  for (let i = 0; i < restaurants; i += 1) {
    // Downtown San Mateo and a few others get several times as many as the rest.
    const area = used[i % 4 ? i % areas : upTo(Math.min(5, areas))];
    const [lat, lon] = area.points[upTo(area.points.length)];
    // One in ten is a chain, with branches within an area and in others.
    const chain = i % 10 === 0;
    const offers = new Map<number, Restaurant['offers'][number]>();
    for (let k = 0; k < 8 + upTo(18); k += 1) {
      const d = ids[upTo(dishes)];
      offers.set(d, { d, names: [data.dishes[d].name], price: String(10 + upTo(15)), ...(k % 11 === 10 && { lunch: false }) });
    }
    const open = { sun: [], mon: [[660, 870], [1020, 1260]], tue: [[660, 1260]], wed: [[690, 900]], thu: [[660, 1260]], fri: [[660, 1260]], sat: [[1020, 1320]] } as Restaurant['hours'];
    data.restaurants.push({
      name: chain ? `Chain ${upTo(CHAINS)}` : `Place ${i}`,
      ...(area.id !== FIRST_AREA && { area: area.id }),
      address: `${i} Example St`,
      ...(i % 20 !== 19 && { at: [lat + (random() - 0.5) * 0.012, lon + (random() - 0.5) * 0.012] as [number, number] }),
      cuisine: 'x',
      website: null,
      hours: i % 12 === 11 ? {} : open,
      offers: [...offers.values()],
      ...(chain && { chain: true as const }),
    });
  }
  return data;
}
