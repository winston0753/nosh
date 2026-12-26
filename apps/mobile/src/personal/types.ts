/**
 * Shape of the bundled pilot data file (assets/pilot/data.json).  It can hold one
 * area or the whole Bay Area; files from before areas existed still load.  Dish IDs are numbers; JSON object keys
 * carry them as strings.
 */

export type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

/** Day keys indexed by JavaScript's Date.getDay() (0 = Sunday). */
export const DAY_KEYS: readonly DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** An opening span in minutes from local midnight: [open, close]. */
export type OpenSpan = [number, number];

export interface Offer {
  /** Dish ID. */
  d: number;
  /** The menu line(s) as written on the restaurant's menu. */
  names: string[];
  /** Menu price as written (for example "18" or "18 / 27"), or null. */
  price: string | null;
  /** False when the dish is only a starter there, or only on a dinner or breakfast menu; missing means lunch is fine. */
  lunch?: boolean;
  /** Food limits that leave it out because of the menu's own words, besides the dish's `no` (D076). */
  no?: string[];
}

export interface Restaurant {
  name: string;
  /** ID of the area it is in (area/areas.json); missing means downtown San Mateo. */
  area?: string;
  address: string;
  /** [latitude, longitude] of that street address; missing when it is only roughly known. */
  at?: [number, number];
  cuisine: string;
  website: string | null;
  hours: Partial<Record<DayKey, OpenSpan[]>>;
  offers: Offer[];
  /** A branch of a chain: it counts for less (D071). */
  chain?: true;
}

export interface Dish {
  name: string;
  country: string;
  /** "main", "small plate", "side", "snack", "dessert", … */
  role: string;
  /** "lunch", "dinner", "breakfast" or "either". */
  meal: string;
  desc: string;
  /** Familiarity 1 (very familiar) … 5; missing means 3. */
  fam?: number;
  /** Food limits that leave this dish out everywhere. */
  no?: string[];
}

/** [otherDishId, similarity 0..1, shared-ingredients reason text]. */
export type Neighbour = [number, number, string];

export interface PilotData {
  area: string;
  built: string;
  /** IDs of the areas that can be picked; missing means every area with a restaurant that can be suggested. */
  ready?: string[];
  /** Who the data comes from, one line each, as the sources ask to be named. */
  credits?: string[];
  /** The food limits that dishes and offers are marked for; missing means none can be kept. */
  limits?: string[];
  restaurants: Restaurant[];
  dishes: Record<string, Dish>;
  nb: Record<string, Neighbour[]>;
}
