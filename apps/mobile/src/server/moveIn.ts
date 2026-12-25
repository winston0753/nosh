/**
 * What a phone that already used Nosh sends when its owner first signs in: the
 * dishes they love, when lunch is, the price limit and what they don't eat.
 *
 * The journal on the phone is neither sent nor deleted.  It stays readable, below
 * the server's (`phoneJournal`).
 */

import { AREAS, FIRST_AREA } from '../personal/area/areas';
import { journal, tasteInputs, type JournalEntry, type KeyValueStorage, type NoshEvent } from '../personal/events';
import { DEFAULT_LUNCH_MINUTE, LUNCH_FIRST_SLOT, LUNCH_LAST_SLOT, LUNCH_WINDOW_END } from '../personal/mealWindow';
import type { ReminderSettings } from '../personal/reminder';
import type { PersonalSettings } from '../personal/settings';
import { ServerError, sortError, type ServerApi } from './api';
import { clockText } from './toCandidate';
import type { FoodLimit, OnboardingUpdate, Plan, PlanInput, Schedule, ScheduleUpdate, ServerArea } from './types';

export const DEFAULT_PRICE_CENTS = 2500;
/** The server takes no more. */
export const MAX_LOVED = 50;
/** A nudge comes this long before eating (D044). */
const NUDGE_MINUTES = 15;
/** Which accounts this phone has moved into.  Account numbers only; kept when they sign out. */
export const MOVED_KEY = 'nosh.server.moved.v1';

export interface MoveInPlan {
  onboarding: OnboardingUpdate;
  lunch: PlanInput;
  timeZone: string;
  /** Not stored on the server: each lunch is asked for with its area. */
  area: string;
}

export interface MoveInInput {
  settings: Pick<PersonalSettings, 'seeds' | 'reminder' | 'area'>;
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
    area: AREAS.some((a) => a.id === settings.area.id) ? settings.area.id : FIRST_AREA,
  };
}

export const phoneTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The area to use on the server: the phone's, if it has dishes there, else the first that does. */
export function areaOnServer(areas: readonly ServerArea[], wanted: string): string | null {
  return (areas.find((a) => a.id === wanted) ?? areas.find((a) => a.ready) ?? areas[0])?.id ?? null;
}

const toInput = ({ meal_type, enabled, local_window_start, local_window_end, active_days, price_ceiling, price_limit_cents, notifications_enabled }: Plan): PlanInput => ({
  meal_type, enabled, local_window_start, local_window_end, active_days, price_ceiling, price_limit_cents, notifications_enabled,
});

/** The schedule with this lunch in it.  A PUT replaces everything, so another meal goes along as it is. */
export function withLunch(schedule: Schedule, lunch: PlanInput, timeZone: string): ScheduleUpdate {
  return { time_zone: timeZone, meals: [lunch, ...schedule.meals.filter((m) => m.meal_type !== 'lunch').map(toInput)] };
}

/** The same schedule with another price limit for lunch; null when there is no lunch yet. */
export function withPriceLimit(schedule: Schedule, cents: number | null): ScheduleUpdate | null {
  const lunch = schedule.meals.find((m) => m.meal_type === 'lunch');
  return lunch ? withLunch(schedule, { ...toInput(lunch), price_limit_cents: cents }, lunch.time_zone) : null;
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

async function movedAccounts(storage: KeyValueStorage): Promise<string[]> {
  try {
    const v: unknown = JSON.parse((await storage.getItem(MOVED_KEY)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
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
  await storage.setItem(MOVED_KEY, JSON.stringify([...new Set([...(await movedAccounts(storage)), userId])]));
  return state === 'pending' ? 'moved' : 'finished';
}

/** The lunches logged on this phone before it had an account, to show below the server's.  Read only. */
export const phoneJournal = (events: readonly NoshEvent[]): JournalEntry[] => journal(events);

/** Saves another price limit on the server. */
export async function savePriceLimit(api: ServerApi, cents: number | null): Promise<Schedule> {
  const next = withPriceLimit(await api.getSchedule(), cents);
  if (!next) throw new ServerError('validation', 'no_lunch', null, 'There is no lunch in the schedule');
  return api.putSchedule(next);
}
