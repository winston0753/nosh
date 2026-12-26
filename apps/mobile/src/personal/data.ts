/**
 * Loads and checks the bundled pilot data.  The file is the owner's private,
 * git-ignored data (assets/pilot/data.json); when it is missing at dev time the
 * bundler substitutes an empty stub and the app shows a clear message instead
 * of crashing.
 */

import type { PilotData } from './types';

export type PilotDataResult =
  | { ok: true; data: PilotData }
  | { ok: false; reason: 'missing' | 'invalid' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const textList = (value: unknown) => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : undefined);

/** Check the top-level shape.  Deep checks would cost startup time for little gain. */
export function parsePilotData(raw: unknown): PilotDataResult {
  if (!isRecord(raw) || Object.keys(raw).length === 0) return { ok: false, reason: 'missing' };
  const { restaurants, dishes, nb } = raw;
  const ready = textList(raw.ready);
  const credits = textList(raw.credits);
  const limits = textList(raw.limits);
  if (!Array.isArray(restaurants) || !isRecord(dishes) || !isRecord(nb)) {
    return { ok: false, reason: 'invalid' };
  }
  if (restaurants.length === 0 || Object.keys(dishes).length === 0) {
    return { ok: false, reason: 'invalid' };
  }
  return {
    ok: true,
    data: {
      area: typeof raw.area === 'string' ? raw.area : 'San Mateo',
      built: typeof raw.built === 'string' ? raw.built : '',
      restaurants: restaurants as PilotData['restaurants'],
      dishes: dishes as PilotData['dishes'],
      nb: nb as PilotData['nb'],
      ...(ready && { ready }),
      ...(credits && { credits }),
      ...(limits && { limits }),
    },
  };
}

/** Dish IDs offered by at least one restaurant, for onboarding search. */
export function offeredDishIds(data: PilotData): number[] {
  const ids = new Set<number>();
  for (const r of data.restaurants) for (const o of r.offers) if (data.dishes[o.d]) ids.add(o.d);
  return [...ids];
}

/** Search offered dishes by name, most familiar first (as the prototype does). */
export function searchDishes(
  data: PilotData,
  query: string,
  exclude: readonly number[] = [],
  limit = 30,
): number[] {
  const q = query.trim().toLowerCase();
  const skip = new Set(exclude);
  return offeredDishIds(data)
    .filter((id) => !skip.has(id))
    .filter((id) => !q || data.dishes[id].name.toLowerCase().includes(q))
    .sort(
      (a, b) =>
        (data.dishes[a].fam ?? 3) - (data.dishes[b].fam ?? 3) ||
        data.dishes[a].name.localeCompare(data.dishes[b].name) ||
        a - b,
    )
    .slice(0, limit);
}

/**
 * Format a menu price close to how it is written ("18 / 27" → "$18 / 27");
 * null when unknown.  "MP" is spelled out, and the menu's own marks around an
 * amount ("$ 11.11", "$11.11/+", "11,") are tidied.
 */
export function formatPrice(price: string | null | undefined): string | null {
  if (price === null || price === undefined) return null;
  const p = String(price).trim().replace(/^\$\s*/, '').replace(/(\/\+|,)$/, '');
  if (!p) return null;
  if (/^\(?(mp|market price)\)?$/i.test(p)) return 'Market price';
  return /^\d/.test(p) ? `$${p}` : p;
}

/** "12:15 PM" for minutes after midnight. */
export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
