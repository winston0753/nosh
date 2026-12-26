/**
 * What a phone that already used Nosh sends when its owner first signs in: the
 * dishes they love, when lunch is, the price limit and what they don't eat.
 *
 * The journal on the phone is neither sent nor deleted.  It stays readable, below
 * the server's, for the first account that moved in.
 */

import { tasteInputs, type KeyValueStorage, type NoshEvent } from '../personal/events';
import { DEFAULT_LUNCH_MINUTE, LUNCH_FIRST_SLOT, LUNCH_LAST_SLOT, LUNCH_WINDOW_END } from '../personal/mealWindow';
import type { ReminderSettings } from '../personal/reminder';
import type { PersonalSettings } from '../personal/settings';
import { ServerError, sortError, type ServerApi } from './api';
import { clockText } from './toCandidate';
import type { FoodLimit, OnboardingUpdate, Plan, PlanInput, Schedule, ScheduleUpdate } from './types';

export const DEFAULT_PRICE_CENTS = 2500;
/** The server takes no more. */
export const MAX_LOVED = 50;
/** A nudge comes this long before eating (D044). */
const NUDGE_MINUTES = 15;
/** Which accounts this phone has moved into, the first one first.  Account numbers only; kept when they sign out. */
export const MOVED_KEY = 'nosh.server.moved.v1';

export interface MoveInPlan {
  onboarding: OnboardingUpdate;
  lunch: PlanInput;
  timeZone: string;
}

export interface MoveInInput {
  settings: Pick<PersonalSettings, 'seeds' | 'reminder'>;
  events: readonly NoshEvent[];
  timeZone: string;
  /** From the two new questions, when they were asked. */
  foodLimits?: readonly FoodLimit[];
  /** null: any price. */
  priceLimitCents?: number | null;
}

/** Lunch starts a little after the nudge, or at the time the phone has always used. */
function lunchStart({ enabled, hour, minute }: ReminderSettings): number {
  const at = hour * 60 + minute + NUDGE_MINUTES;
  return enabled && at >= LUNCH_FIRST_SLOT && at <= LUNCH_LAST_SLOT ? at : DEFAULT_LUNCH_MINUTE;
}

export function planMoveIn({ settings, events, timeZone, foodLimits = [], priceLimitCents = DEFAULT_PRICE_CENTS }: MoveInInput): MoveInPlan {
  return {
    onboarding: {
      food_limits: [...foodLimits],
      // Pinned first, in their order, then the ones enjoyed at lunch.
      loved_dish_ids: tasteInputs(settings.seeds, events).liked.slice(0, MAX_LOVED),
      completed: true,
    },
    lunch: {
      meal_type: 'lunch',
      enabled: true,
      local_window_start: clockText(lunchStart(settings.reminder)),
      local_window_end: clockText(LUNCH_WINDOW_END),
      // Every day, as on the phone.  Only its nudge keeps to weekdays.
      active_days: [0, 1, 2, 3, 4, 5, 6],
      price_ceiling: null,
      price_limit_cents: priceLimitCents,
      notifications_enabled: settings.reminder.enabled,
    },
    timeZone,
  };
}

export const phoneTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const toInput = ({ meal_type, enabled, local_window_start, local_window_end, active_days, price_ceiling, price_limit_cents, notifications_enabled }: Plan): PlanInput => ({
  meal_type, enabled, local_window_start, local_window_end, active_days, price_ceiling, price_limit_cents, notifications_enabled,
});

/** The schedule with this lunch in it.  A PUT replaces everything, so another meal goes along as it is. */
export function withLunch(schedule: Schedule, lunch: PlanInput, timeZone: string): ScheduleUpdate {
  return { time_zone: timeZone, meals: [lunch, ...schedule.meals.filter((m) => m.meal_type !== 'lunch').map(toInput)] };
}

/** The same schedule with something else for lunch; null when there is no lunch yet. */
function changeLunch(schedule: Schedule, change: Partial<PlanInput>): ScheduleUpdate | null {
  const lunch = schedule.meals.find((m) => m.meal_type === 'lunch');
  return lunch ? withLunch(schedule, { ...toInput(lunch), ...change }, lunch.time_zone) : null;
}

/** The bundled data can have a dish the server's catalog lacks.  The server names them, and refuses the whole list. */
function unknownDishes(e: unknown): number[] {
  const { kind, message } = sortError(e);
  const list = kind === 'validation' ? /^Not in the catalog: ([\d, ]+)$/.exec(message) : null;
  return list ? list[1].split(',').map(Number) : [];
}

async function putOnboarding(api: ServerApi, body: OnboardingUpdate): Promise<void> {
  try {
    await api.putOnboarding(body);
  } catch (e) {
    const unknown = unknownDishes(e);
    if (!unknown.length) throw e;
    await api.putOnboarding({ ...body, loved_dish_ids: body.loved_dish_ids.filter((id) => !unknown.includes(id)) });
  }
}

export async function movedAccounts(storage: KeyValueStorage): Promise<string[]> {
  try {
    const v: unknown = JSON.parse((await storage.getItem(MOVED_KEY)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** After this the account is never asked to move in again by itself.  Gives all of them. */
export async function markMoved(storage: KeyValueStorage, userId: string): Promise<string[]> {
  const all = [...new Set([...(await movedAccounts(storage)), userId])];
  await storage.setItem(MOVED_KEY, JSON.stringify(all));
  return all;
}

/** For an account that no longer exists. */
export async function forgetAccount(storage: KeyValueStorage, userId: string): Promise<void> {
  await storage.setItem(MOVED_KEY, JSON.stringify((await movedAccounts(storage)).filter((id) => id !== userId)));
}

export type MoveInResult =
  | 'moved'
  /** This phone moved in before.  Also after the account's data was deleted: it must not come back by itself. */
  | 'already'
  /** The account finished onboarding elsewhere.  Nothing was changed. */
  | 'finished';

/**
 * Runs once for each account.  Safe to repeat after a failure: "finished" is the last
 * thing the server is told, so until then everything is sent again.
 *
 * `again`: this account moved in before and is `pending` once more, because its data was
 * deleted, and the user has just gone through the questions again.  Make the plan from
 * those answers.  Without it the account would stay without a lunch schedule for good.
 */
export async function moveIn(api: ServerApi, userId: string, plan: MoveInPlan, storage: KeyValueStorage, again = false): Promise<MoveInResult> {
  const moved = await movedAccounts(storage);
  if (moved.includes(userId) && !again) return 'already';
  const { state } = await api.getOnboarding();
  if (state === 'pending') {
    await api.putSchedule(withLunch(await api.getSchedule(), plan.lunch, plan.timeZone));
    await putOnboarding(api, plan.onboarding);
  }
  await markMoved(storage, userId);
  return state === 'pending' ? 'moved' : 'finished';
}

async function saveLunch(api: ServerApi, change: Partial<PlanInput>): Promise<Schedule> {
  const next = changeLunch(await api.getSchedule(), change);
  if (!next) throw new ServerError('validation', 'no_lunch', null, 'There is no lunch in the schedule');
  return api.putSchedule(next);
}

/** null: any price. */
export const savePriceLimit = (api: ServerApi, cents: number | null) => saveLunch(api, { price_limit_cents: cents });
/** Minutes after midnight. */
export const saveLunchTime = (api: ServerApi, minute: number) =>
  saveLunch(api, { local_window_start: clockText(minute), local_window_end: clockText(LUNCH_WINDOW_END) });
