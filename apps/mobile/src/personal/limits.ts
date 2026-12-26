/**
 * What the user does not eat, and the most a dish may cost (D063, D064, D076).  Both are
 * applied to the data before anything is ranked, planned or drawn, so no rule can bring
 * a dish back.  Pure.
 *
 * The food marks are guesses from generated dish descriptions and menu words, written
 * into the data by prototypes/lunch-pick/add_limits.py.  They are no allergy check.
 */

import type { PilotData } from './types';

export type FoodLimit = 'meat_and_fish' | 'pork' | 'beef' | 'fish' | 'shellfish' | 'dairy' | 'spicy';

export const LIMITS: readonly { id: FoodLimit; label: string; note?: string }[] = [
  { id: 'meat_and_fish', label: 'Meat and fish', note: 'Vegetarian' },
  { id: 'pork', label: 'Pork' },
  { id: 'beef', label: 'Beef' },
  { id: 'fish', label: 'Fish' },
  { id: 'shellfish', label: 'Shellfish' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'spicy', label: 'Spicy food' },
];

/** "Pork, Shellfish" */
export const limitList = (limits: readonly FoodLimit[]) => LIMITS.filter((l) => limits.includes(l.id)).map((l) => l.label).join(', ');

/** In dollars; null is any price. */
export const PRICES: readonly (number | null)[] = [15, 20, 25, null];

export interface Limits {
  /** What to leave out. */
  food: readonly FoodLimit[];
  price: number | null;
}

export const NO_LIMITS: Limits = { food: [], price: null };

export const isLimited = ({ food, price }: Limits) => food.length > 0 || price !== null;

export function parseLimits(v: Partial<Limits> | undefined): Limits {
  const food = Array.isArray(v?.food) ? v.food : [];
  return {
    food: LIMITS.map((l) => l.id).filter((id) => food.includes(id)),
    price: typeof v?.price === 'number' && PRICES.includes(v.price) ? v.price : null,
  };
}

/** The first amount in a price as the menu writes it, in dollars: 18 for "18 / 27".  Null when there is none. */
export function dollars(price: string | null): number | null {
  const amount = /\d+(?:\.\d+)?/.exec(price ?? '')?.[0];
  return amount === undefined ? null : Number(amount);
}

/** The limits this data can tell about, in their usual order; without marks, none. */
export const knownLimits = (data: PilotData) => LIMITS.filter((l) => data.limits?.includes(l.id));

/**
 * The same restaurants with only the offers that fit.  A dish without a listed price does
 * not fit a price limit (D064).  A limit the data has no marks for leaves nothing, because
 * Nosh could not keep it.  Without limits, the same object.
 */
export function withinLimits(data: PilotData, limits: Limits): PilotData {
  if (!isLimited(limits)) return data;
  const { food, price } = limits;
  const blind = food.some((f) => !data.limits?.includes(f));
  const out = (no: readonly string[] | undefined) => no !== undefined && food.some((f) => no.includes(f));
  const affordable = (p: string | null) => {
    if (price === null) return true;
    const cost = dollars(p);
    return cost !== null && cost <= price;
  };
  return {
    ...data,
    restaurants: data.restaurants.map((r) => ({
      ...r,
      offers: blind ? [] : r.offers.filter((o) => affordable(o.price) && !out(o.no) && !out(data.dishes[o.d]?.no)),
    })),
  };
}

/** "no pork or dairy, and nothing over $15" */
export function limitWords({ food, price }: Limits): string {
  const names = LIMITS.filter((l) => food.includes(l.id)).map((l) => l.label.toLowerCase().replace(' and ', ' or '));
  const last = names.pop();
  return [last && `no ${names.length ? `${names.join(', ')} or ` : ''}${last}`, price !== null && `nothing over $${price}`].filter(Boolean).join(', and ');
}
