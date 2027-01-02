/**
 * After lunch, without how it looks: which question is next, what each answer
 * records, and what the payoff may say.  The step comes from the saved events, so
 * a double tap, a reopened question or a restart never records twice (D038).
 */

import { areaById, FIRST_AREA } from '../area/areas';
import { daysBetween } from '../recent';
import {
  eventIds, journal, normalizeDishName, tasteInputs, type ConfirmInput, type EventDraft, type MealOutcome, type MealSession,
  type NoshEvent,
} from '../events';
import { FIRST_CITY } from '../links';
import type { Atlas } from '../map/atlas';
import { mapHistory } from '../map/mapDay';
import type { LunchWindow } from '../mealWindow';
import { formatReminderTime, planReminders, type ReminderSettings } from '../reminder';
import { midSentence } from '../taste/copy';
import type { PilotData } from '../types';

export type LunchStep = 'ate' | 'other' | 'enjoy' | 'didnt' | 'payoff';

/** Under an answer that waits on the phone (D078). */
export const KEPT_NOTE = 'Saved on this phone until Nosh can send it.';

/** `choosing`: "something else" was tapped, and no dish given yet. */
export function lunchStep(session: MealSession, choosing: boolean): LunchStep {
  if (!session.confirm) return choosing ? 'other' : 'ate';
  if (session.confirm.outcome === 'didnt_go') return 'didnt';
  return session.enjoy ? 'payoff' : 'enjoy';
}

/** The restaurant's other dishes, by name.  `data` has every area, because the phone may have moved since. */
export function otherDishes(data: PilotData, session: MealSession): number[] {
  const { go } = session;
  if (!go) return [];
  const ids = new Set<number>();
  const named = data.restaurants.filter((r) => r.name === go.restaurant);
  const place =
    named.find((r) => r.address === go.address) ??
    named.find((r) => areaById(r.area ?? FIRST_AREA)?.city === (go.city ?? FIRST_CITY)) ??
    named[0];
  for (const o of place?.offers ?? []) if (o.d !== go.dishId && data.dishes[o.d]) ids.add(o.d);
  return [...ids].sort((a, b) => data.dishes[a].name.localeCompare(data.dishes[b].name));
}

/** What to save for an answer to "Did you eat it?"; null without a Go to answer for. */
export function confirmInput(session: MealSession, outcome: MealOutcome, dishId: number | null, dishName: string | null): ConfirmInput | null {
  const { go } = session;
  if (!go) return null;
  return {
    windowKey: session.windowKey,
    outcome,
    dishId,
    dishName,
    restaurant: go.restaurant,
    pickDishId: go.dishId,
    pickWasFirst: session.anotherCount === 0,
  };
}

/** A typed dish: the known one with that name, or the words as typed.  Null when nothing was typed. */
export function typedDish(data: PilotData, typed: string): { dishId: number | null; dishName: string } | null {
  const name = typed.trim();
  if (!name) return null;
  const match = Object.entries(data.dishes).find(([, d]) => normalizeDishName(d.name) === normalizeDishName(name));
  return match ? { dishId: Number(match[0]), dishName: match[1].name } : { dishId: null, dishName: name };
}

/** `enjoyed` is null for Skip. */
export const enjoyDraft = (windowKey: string, enjoyed: boolean | null): EventDraft => ({
  id: eventIds.enjoy(windowKey), type: 'enjoy', windowKey, enjoyed,
});

/** "Today", "Yesterday", "Friday" or "Dec 3". */
export function lunchDay(windowKey: string, today: string): string {
  const ago = daysBetween(windowKey, today);
  if (ago === 0) return 'Today';
  if (ago === -1) return 'Tomorrow';
  if (ago === 1) return 'Yesterday';
  const [y, m, d] = windowKey.split('#')[0].split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  return ago > 1 && ago < 7
    ? date.toLocaleDateString('en-US', { weekday: 'long' })
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const ordinal = (n: number) => {
  const tail = n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${tail}`;
};

export interface Tally {
  /** Dish IDs, the pinned ones too. */
  tried: readonly number[];
  /** All of them, with typed dishes that Nosh does not know. */
  dishes: number;
  countries: number;
}

/**
 * The one way to count "dishes tried" and countries, for the payoff and for You (D073):
 * every dish eaten at a lunch or loved, each once, as on the map.
 */
export function tally(data: PilotData, events: readonly NoshEvent[], seeds: readonly number[]): Tally {
  const { tried } = mapHistory(events, seeds);
  const typed = new Set(journal(events).filter((j) => j.dishId === null).map((j) => normalizeDishName(j.dishName)));
  const countries = new Set(tried.map((id) => data.dishes[id]?.country).filter(Boolean));
  return { tried, dishes: tried.length + typed.size, countries: countries.size };
}

export interface Payoff {
  title: string;
  sub: string;
  /** Every dish tried, with the ones named as loved in onboarding: what the map shows in color. */
  dishes: number;
  countries: number;
  /** Set when this lunch was the first dish from there. */
  newCountry: string | null;
  love: string | null;
  /** A road this lunch opened, or what is still waiting.  The words around a dish's name. */
  road: { before: string; dish: string; after: string } | null;
  /** "8th", for a dish that is a new town. */
  town: string | null;
  dishId: number | null;
}

/**
 * Everything here is counted from what was saved.  Null until both questions are answered.
 * `partial`: the earlier lunches are not loaded, so nothing is said about them.
 */
export function payoff(
  data: PilotData, atlas: Atlas | null, events: readonly NoshEvent[], seeds: readonly number[], session: MealSession, partial = false,
): Payoff | null {
  const { confirm, enjoy, go } = session;
  if (!confirm?.dishName || !enjoy) return null;
  const { dishId, isNew } = confirm;
  /** Only the server can say whether it was new, and it has not been asked yet (D078). */
  const unsure = confirm.unsent !== undefined;
  const { enjoyed } = enjoy;
  const name = midSentence(confirm.dishName);
  const { tried, dishes, countries } = tally(data, events, seeds);
  const countryOf = (id: number) => data.dishes[id]?.country;
  const country = dishId === null ? undefined : countryOf(dishId);
  const newCountry = isNew && !partial && country && !tried.some((id) => id !== dishId && countryOf(id) === country) ? country : null;
  const onMap = dishId !== null && data.dishes[dishId] !== undefined;
  const town = isNew && !partial && onMap ? ordinal(tried.filter((id) => data.dishes[id]).length) : null;

  let title: string;
  let sub: string;
  if (enjoyed === false) {
    title = isNew ? 'Now you know' : 'Fair enough';
    sub = unsure ? `${confirm.dishName} is in your journal.` : isNew ? 'Not one for you, but it still counts as tried.' : 'It stays on your map as tried.';
  } else if (isNew) {
    title = 'New to you!';
    if (newCountry) sub = `Your first dish from ${newCountry} is on the map.`;
    else sub = town ? `Your ${town} town: ${name}.` : `${confirm.dishName} is in your journal.`;
  } else {
    title = 'Good lunch';
    sub = onMap && !unsure && !partial ? `You already had ${name} on your map.` : `${confirm.dishName} is in your journal.`;
  }

  let love: string | null = null;
  if (enjoyed && dishId !== null && !unsure && !partial) {
    const before = events.filter((e) => e.windowKey !== session.windowKey);
    love = tasteInputs(seeds, before).liked.includes(dishId) ? 'Already in dishes you love' : 'Added to dishes you love';
  }

  let road: Payoff['road'] = null;
  if (partial) {
    // A road from nowhere would be a guess.
  } else if (confirm.outcome === 'ate_other' && go && !tried.includes(go.dishId)) {
    road = { before: '', dish: go.dishName, after: ' is still there to try.' };
  } else if (atlas && isNew && dishId !== null) {
    // A dish that eats like this one, and had no road from anything tried before.
    let best = 0;
    for (const p of atlas.places.values()) {
      const like = atlas.likeness(dishId, p.dishId);
      if (like <= best || !p.lunch || tried.includes(p.dishId)) continue;
      if (tried.some((id) => id !== dishId && atlas.likeness(id, p.dishId) > 0)) continue;
      best = like;
      road = { before: enjoyed === false ? 'Next door: ' : 'This opens a road to ', dish: midSentence(p.name), after: '.' };
    }
  }
  return { title, sub, dishes, countries, newCountry, love, road, town, dishId };
}

interface NextInput {
  /** The lunch just answered. */
  windowKey: string;
  lunch: LunchWindow;
  now: Date;
  reminder: ReminderSettings;
  events: readonly NoshEvent[];
}

/** When the next pick comes, by the rules the app has: a lunch's pick shows from 3 PM the day before. */
export function nextPickLine({ windowKey, lunch, now, reminder, events }: NextInput): string {
  if (windowKey !== lunch.key) return `${lunch.isToday ? 'Today' : 'Tomorrow'}’s pick is waiting.`;
  const pick = `Your next pick appears after 3 PM${lunch.isToday ? '' : ' tomorrow'}.`;
  const nudge = planReminders({ reminder, now, data: null, seeds: [], events, count: 1 })[0];
  if (!nudge) return pick;
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime();
  const days = Math.round((midnight(nudge.at) - midnight(now)) / 86_400_000);
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : nudge.at.toLocaleDateString('en-US', { weekday: 'long' });
  return `${pick} Your nudge comes ${day} at ${formatReminderTime(reminder)}.`;
}
