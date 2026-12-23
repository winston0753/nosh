/**
 * The map's five flavor regions, and the rule that puts every dish in one.
 *
 * The bundled data has no flavor or cooking facts, only a name, a country and a
 * one-line description, so the rule reads those.  First match wins.  A region is
 * permanent for a dish as long as its name and description stay the same; to move
 * one dish by hand, add it to `CORRECTIONS`.
 */

import type { Dish } from '../types';

export type RegionName =
  | 'Bright and sour'
  | 'Curry and comfort'
  | 'Broth'
  | 'Char and grill'
  | 'Chile and salsa';

export const REGION_NAMES: readonly RegionName[] = [
  'Bright and sour',
  'Curry and comfort',
  'Broth',
  'Char and grill',
  'Chile and salsa',
];

/** Dishes the rules put in the wrong place, by catalog ID. */
const CORRECTIONS: Readonly<Record<number, RegionName>> = {
  89: 'Char and grill', // Lahmacun: baked, the lemon is only a garnish
  204: 'Curry and comfort', // Jiaozi: the vinegar is only a dip
  766: 'Curry and comfort', // Lechon kawali: as above
  952: 'Char and grill', // Kathi roll: skewer-grilled, the chili is a sauce
  1936: 'Curry and comfort', // Fried chicken sandwich: the pickles are a topping
  2003: 'Chile and salsa', // Taco salad
  2686: 'Char and grill', // Roast duck over rice: the pickled ginger is a garnish
  3784: 'Curry and comfort', // Crab roe noodles: vinegar is a seasoning
};

const RAW_FISH = /\b(sushi|nigiri|sashimi|poke|ceviche|chirashi|kaisendon|tekkadon|hoedeopbap|maki|uramaki|ikura|uni don|carpaccio|raw)\b/i;
const SOUP_NAME =
  /soup|ramen|\bpho\b|\budon\b|jjigae|\bguk\b|\btang\b|chowder|caldo|tom yum|tom kha|sinigang|bisque|stew\b|\bbun (bo hue|rieu|mam)\b|congee|jook|hot pot|shabu|oden|naengmyeon|paomo|lomi|molo|laksa/i;
const SOUP = /\b(soup|broth|dashi and soy broth)\b/i;
/** Broth as a side or a sauce, not the dish. */
const NOT_SOUP = /soup dumpling|paired with|cup of|fish sauce broth|without broth|stir-fried|tossed/i;
const CURRY = /\bcurry\b|masala|korma|vindaloo|\bdal\b|chole|rogan|butter chicken|coconut-milk/i;
const HEAT =
  /\bspicy\b|\bchil(i|e|ies|es|li|lies)\b|gochujang|sichuan|jalape|salsa|sriracha|kimchi|buffalo|\bmala\b|numbing|diavola|holy basil/i;
const FIRE =
  /grill|charcoal|barbecue|\bbbq\b|skewer|\broast|kebab|kofte|köfte|teriyaki|yakitori|shioyaki|burger|patty|cheesesteak|smoked|spit-|wok|stir-fried|seared|tandoor|broiled|\bmelt\b/i;
/** Cooked over or in front of fire, whatever is served with it. */
const OPEN_FIRE = /spit-roast|skewer|charcoal|kebab|barbecue|grilled and basted|grilled sweet|\bgyro|shawarma/i;
const BRIGHT =
  /salad|\blimes?\b|lemon|vinegar|tamarind|calamansi|pickle|sour\b|citrus|nuoc cham|rice paper|spring roll|chilled|\bcold\b|cucumber|fresh herbs|avocado|slaw|yuzu|ponzu|tzatziki/i;

export function regionOf(id: number, dish: Dish): RegionName {
  const fixed = CORRECTIONS[id];
  if (fixed) return fixed;
  const { name, desc, country } = dish;
  const all = `${name}. ${desc}`;
  if (country === 'Mexico') return 'Chile and salsa';
  if (RAW_FISH.test(all) || /(?<!kathi) roll$/i.test(name)) return 'Bright and sour';
  if (/curry/i.test(name)) return 'Curry and comfort';
  if (SOUP_NAME.test(name) || (SOUP.test(desc) && !NOT_SOUP.test(desc))) return 'Broth';
  if (CURRY.test(all)) return 'Curry and comfort';
  if (HEAT.test(all)) return 'Chile and salsa';
  if (OPEN_FIRE.test(all)) return 'Char and grill';
  if (BRIGHT.test(name)) return 'Bright and sour';
  if (FIRE.test(name)) return 'Char and grill';
  if (BRIGHT.test(desc)) return 'Bright and sour';
  if (FIRE.test(desc)) return 'Char and grill';
  return 'Curry and comfort';
}
