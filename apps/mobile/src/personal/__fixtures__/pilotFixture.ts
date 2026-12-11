/**
 * A small, invented data set for tests.  Every dish, restaurant, address and
 * price here is made up; it is NOT the private pilot data.
 */

import type { PilotData } from '../types';

export const pilotFixture: PilotData = {
  area: 'Testville',
  built: '2026-01-01',
  restaurants: [
    {
      name: 'Alpha Kitchen',
      address: '1 Example St',
      cuisine: 'Japan',
      website: 'https://alpha.example/',
      hours: { mon: [[660, 840]] },
      offers: [
        { d: 10, names: ['Alpha Noodle Soup', 'House noodle soup'], price: '14' },
        { d: 11, names: ['Beta Broth Noodles'], price: '$15.50' },
        { d: 15, names: ['Zeta Cake'], price: '8' },
      ],
    },
    {
      name: 'Beta Cafe',
      address: '2 Sample Ave',
      cuisine: 'Mexico',
      website: null,
      // Closes at noon: open for a 11:30 lunch, not for 11:45 (needs 30 minutes).
      hours: { mon: [[690, 720]] },
      offers: [
        { d: 12, names: ['Gamma Rice Bowl'], price: null },
        { d: 13, names: ['Delta Taco Plate'], price: '11' },
      ],
    },
    {
      name: 'Gamma Grill',
      address: '3 Fictional Blvd',
      cuisine: 'United States',
      website: 'https://gamma.example/',
      hours: { mon: [[600, 900]], tue: [] },
      offers: [
        { d: 13, names: ['Taco plate'], price: '12' },
        { d: 16, names: ['Eta Flatbread'], price: '10' },
        { d: 14, names: ['Epsilon Curry'], price: '16' },
        { d: 17, names: ['Theta Breakfast Hash'], price: '9' },
      ],
    },
  ],
  dishes: {
    '10': { name: 'Alpha Noodle Soup', country: 'Japan', role: 'main', meal: 'either', desc: 'Invented.', fam: 1 },
    '11': { name: 'Beta Broth Noodles', country: 'Vietnam', role: 'main', meal: 'lunch', desc: 'Invented.', fam: 2 },
    '12': { name: 'Gamma Rice Bowl', country: 'South Korea', role: 'main', meal: 'either', desc: 'Invented.', fam: 3 },
    '13': { name: 'Delta Taco Plate', country: 'Mexico', role: 'main', meal: 'either', desc: 'Invented.', fam: 2 },
    '14': { name: 'Epsilon Curry', country: 'India', role: 'main', meal: 'dinner', desc: 'Dinner only.', fam: 2 },
    '15': { name: 'Zeta Cake', country: 'France', role: 'dessert', meal: 'either', desc: 'Not a main.', fam: 1 },
    '16': { name: 'Eta Flatbread', country: 'Atlantis', role: 'main', meal: 'either', desc: 'Invented.', fam: 4 },
    '17': { name: 'Theta Breakfast Hash', country: 'United States', role: 'main', meal: 'breakfast', desc: 'x', fam: 1 },
  },
  nb: {
    '10': [
      [11, 0.5, 'broth, noodles'],
      [12, 0.3, 'scallion'],
      [16, 0.1, ''],
    ],
    '11': [[10, 0.5, 'broth, noodles']],
    '13': [
      [16, 0.55, 'flatbread, salsa'],
      [12, 0.2, 'rice'],
    ],
  },
};
