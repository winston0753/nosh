/**
 * The server's picks and meals in the shapes the screens already draw.  Pure.
 *
 * The server decides what a pick is, its price, its closing time and its reason.
 * The bundled data only adds what the server does not send: a restaurant's
 * website and its point.
 */

import { km, type Point } from '../personal/area/areas';
import { formatPrice } from '../personal/data';
import type { ConfirmEvent, EnjoyEvent, PickSnapshot, ResponseEvent, Unsent } from '../personal/events';
import type { Candidate } from '../personal/rank';
import type { DayKey, Dish, PilotData, Restaurant } from '../personal/types';
import type { KeptAnswer } from './answers';
import type { DishCard, DishSummary, PendingMeal, ServerMeal, ServerProposal } from './types';

export interface ServerCandidate extends Candidate {
  proposalId: string;
}

/** Stands for a dish without a catalog number. */
export const NO_DISH = -1;

/** 1800 → "18", 1550 → "15.50": as the bundled data writes prices. */
export function priceText(cents: number | null): string | null {
  if (cents === null) return null;
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** "15:00" → 900. */
export function clockMinute(time: string | null | undefined): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 735 → "12:15". */
export const clockText = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Why this dish, in the words the ranking on the phone uses. */
export function whyText({ like_dish: like, shared_ingredients: shared, pick_kind: kind, is_new: isNew }: DishCard): string {
  if (like) return `Eats like ${like.name}${shared.length ? `: both built on ${shared.join(', ')}` : ''}.`;
  if (kind === 'familiar' && !isNew) return 'One you already enjoy.';
  if (kind === 'well_known') return 'Popular nearby. Add dishes you enjoy to tailor this.';
  return isNew ? 'Something new for you.' : 'One you have had before.';
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The street part: one side may add the city. */
const street = (address: string) => plain(address.split(',')[0]);

/** The bundled restaurants by name, made once: there are thousands, and every lunch of the journal looks. */
const byName = new WeakMap<readonly Restaurant[], Map<string, Restaurant[]>>();
function restaurantsNamed(list: readonly Restaurant[], name: string): Restaurant[] {
  let index = byName.get(list);
  if (!index) {
    index = new Map();
    for (const r of list) index.set(plain(r.name), [...(index.get(plain(r.name)) ?? []), r]);
    byName.set(list, index);
  }
  return index.get(plain(name)) ?? [];
}

/** The same branch in the bundled data; without an address, only when the name is there once. */
export function bundledRestaurant(data: PilotData, name: string, address: string | null): Restaurant | null {
  const named = restaurantsNamed(data.restaurants, name);
  if (address === null) return named.length === 1 ? named[0] : null;
  const at = street(address);
  return named.find((r) => street(r.address) === at) ?? null;
}

const toDish = (d: Omit<DishSummary, 'us_familiarity'> & { us_familiarity?: number }): Dish => ({
  name: d.name,
  country: d.home_country,
  role: 'main',
  meal: 'either',
  desc: d.description,
  ...(d.us_familiarity !== undefined && { fam: d.us_familiarity }),
});

/**
 * The bundled data with dishes it does not have, which the server's catalog can.
 * The map, the journal and the questions look dishes up in it.  The same object when nothing is missing.
 */
export function withDishes(data: PilotData, dishes: readonly (Omit<DishSummary, 'us_familiarity'> & { us_familiarity?: number })[]): PilotData {
  const missing = dishes.filter((d) => !data.dishes[d.id]);
  if (!missing.length) return data;
  return { ...data, dishes: { ...data.dishes, ...Object.fromEntries(missing.map((d) => [d.id, toDish(d)])) } };
}

export interface CandidateContext {
  data: PilotData;
  /** The restaurant's area, where known, else the session's. */
  area: string;
  day: DayKey;
  /** When lunch is, minutes after midnight. */
  minute: number;
  /** The restaurant's own point, from the options. */
  point?: [number, number] | null;
  /** The phone's, in memory only. */
  position?: Point | null;
}

/** Null for a restaurant proposal, which the taste map cannot show. */
export function toCandidate(proposal: ServerProposal, ctx: CandidateContext): ServerCandidate | null {
  const card = proposal.dish;
  if (!card) return null;
  const known = bundledRestaurant(ctx.data, proposal.place_name, proposal.address);
  const until = clockMinute(card.open_until);
  // Past midnight counts on from the day of the lunch.
  const closes = until !== null && until <= ctx.minute ? until + 24 * 60 : until;
  const spans = known?.hours[ctx.day] ?? [];
  // The bundled hours show only while they say what the server says.
  const agree = closes !== null && spans.some(([from, to]) => from <= ctx.minute && to === closes);
  const point = ctx.point ?? known?.at ?? null;
  return {
    proposalId: proposal.id,
    restaurant: {
      name: proposal.place_name,
      area: known?.area ?? ctx.area,
      address: proposal.address ?? '',
      ...(point && { at: point }),
      cuisine: known?.cuisine ?? '',
      website: known?.website ?? null,
      hours: known && agree ? known.hours : {},
      offers: known?.offers ?? [],
    },
    offer: { d: card.id, names: card.menu_names, price: priceText(card.price_cents) },
    dish: { ...toDish(card), ...ctx.data.dishes[card.id], name: card.name, country: card.home_country, desc: card.description },
    dishId: card.id,
    score: 0, // the server ranks; nothing on the phone compares its picks
    why: whyText(card),
    openUntil: closes ?? 0, // 0: not known
    closes,
    like: card.like_dish && { name: card.like_dish.name, shared: card.shared_ingredients },
    isNew: card.is_new,
    ...(ctx.position && { km: point && km(ctx.position, point) }),
  };
}

/** What the card showed at Go.  No distance: it must not be saved. */
export function toSnapshot(c: Candidate, minute: number, city: string | undefined): PickSnapshot {
  return {
    dishId: c.dishId,
    dishName: c.dish.name,
    restaurant: c.restaurant.name,
    address: c.restaurant.address,
    ...(city !== undefined && { city }),
    website: c.restaurant.website,
    price: c.offer.price,
    why: c.why,
    isNew: c.isNew,
    minute,
  };
}

/** A Go whose card this phone never showed, or no longer has: the dish and the restaurant are all the server still tells. */
export function goFrom(
  meal: Pick<PendingMeal, 'place_name'> & { address?: string | null } & { dish: DishSummary | null; dish_name?: string | null },
  data: PilotData,
  minute: number,
  isNew: boolean,
): PickSnapshot {
  const known = bundledRestaurant(data, meal.place_name, meal.address ?? null);
  return {
    dishId: meal.dish?.id ?? NO_DISH,
    dishName: meal.dish?.name ?? meal.dish_name ?? 'your pick',
    restaurant: meal.place_name,
    address: meal.address ?? known?.address ?? '',
    website: known?.website ?? null,
    price: null,
    why: '',
    isNew,
    minute,
  };
}

export const goEvent = (windowKey: string, at: string, pick: PickSnapshot): ResponseEvent => ({
  id: `${windowKey}:go`, at, windowKey, type: 'response', action: 'go', dishId: pick.dishId, restaurant: pick.restaurant, pick,
});

/** The answers of a meal as the events the phone would have saved, so that the journal, the map and the payoff can count them. */
export function mealEvents(m: ServerMeal): (ConfirmEvent | EnjoyEvent)[] {
  const base = { at: m.confirmed_at, windowKey: m.meal_window_key };
  const confirm: ConfirmEvent = {
    ...base,
    id: `${m.meal_window_key}:confirm`,
    type: 'confirm',
    outcome: m.outcome,
    dishId: m.dish?.id ?? null,
    dishName: m.dish_name,
    restaurant: m.place_name,
    isNew: m.is_new,
    firstPick: m.is_first_pick,
  };
  if (!m.enjoyment_answered) return [confirm];
  return [confirm, { ...base, id: `${m.meal_window_key}:enjoy`, type: 'enjoy', enjoyed: m.enjoyed }];
}

/**
 * The same for an answer the server does not have yet (D078).  Whether the dish was new
 * or the first pick, and which dish typed words name, only the server can say.
 */
export function keptEvents({ windowKey, at, go, answer, dish, enjoyment }: KeptAnswer, unsent: Unsent): (ConfirmEvent | EnjoyEvent)[] {
  const base = { at, windowKey, unsent };
  const events: (ConfirmEvent | EnjoyEvent)[] = [];
  if (answer) {
    const picked = { dishId: go.dishId === NO_DISH ? null : go.dishId, dishName: go.dishName };
    const other = { dishId: dish?.id ?? null, dishName: dish?.name ?? ('dish_name' in answer ? answer.dish_name : 'Another dish') };
    const ate = answer.outcome === 'didnt_go' ? { dishId: null, dishName: null } : answer.outcome === 'ate_pick' ? picked : other;
    events.push({ ...base, id: `${windowKey}:confirm`, type: 'confirm', outcome: answer.outcome, ...ate, restaurant: go.restaurant, isNew: false, firstPick: false });
  }
  if (enjoyment) events.push({ ...base, id: `${windowKey}:enjoy`, type: 'enjoy', enjoyed: enjoyment.enjoyed });
  return events;
}

/** "$25", or "Any price". */
export const limitText = (cents: number | null) => formatPrice(priceText(cents)) ?? 'Any price';
