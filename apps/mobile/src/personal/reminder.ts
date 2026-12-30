/**
 * The weekday lunch reminder: local notifications scheduled on the phone
 * (expo-notifications), with no push server.  Planning is pure so it can be
 * tested without the native module.
 *
 * Each reminder teases that lunch's pick by its home country and then names
 * it ("Feeling Thai today?" / "Larb at New Thai Elephant, open till 3 PM.
 * Open Nosh and slide to go."), with no action buttons; tapping it opens Today.
 * This is the owner's decision for personal mode (2026-12-16, recorded in
 * DECISIONS.md); it does not change D035 for the server-backed pilot.
 *
 * Weekly repeats cannot carry per-day text, so the plan is one-off date
 * triggers for the next few weekday lunch windows, each ranked with the same
 * inputs Today would use.  IDs are per window (`nosh-lunch-YYYY-MM-DD`), so a
 * reschedule replaces rather than duplicates.  A window that already has Go
 * or Not today gets no reminder.  The pick each reminder names is kept
 * ("announced") so Today shows that same dish first.
 */

import { picksIn, restaurantOf } from './area/areas';
import { placesFor } from './area/nearby';
import { countryAdjective } from './countries';
import { formatMinutes } from './data';
import { DECK_SIZE } from './deck';
import { sessionFor, tasteInputs, type NoshEvent } from './events';
import { LUNCH_WINDOW_END, currentLunchWindow, localDate } from './mealWindow';
import { candidateKey, topPick, type Candidate } from './rank';
import { RECENT_DAYS, daysBetween, openPicks, pastPicks, recentDishes, type ShownPicks } from './recent';
import type { PilotData, Restaurant } from './types';

export interface ReminderSettings {
  enabled: boolean;
  hour: number;
  minute: number;
}

export const DEFAULT_REMINDER: ReminderSettings = { enabled: false, hour: 11, minute: 45 };

export const REMINDER_ID_PREFIX = 'nosh-lunch-';
export const REMINDER_URL = '/personal';

export function clampReminderTime(hour: number, minute: number): { hour: number; minute: number } {
  let total = Math.round(hour * 60 + minute);
  total = ((total % 1440) + 1440) % 1440;
  return { hour: Math.floor(total / 60), minute: total % 60 };
}

/** Shift the reminder time by `delta` minutes, wrapping around midnight. */
export function shiftReminder(r: ReminderSettings, delta: number): ReminderSettings {
  return { ...r, ...clampReminderTime(r.hour, r.minute + delta) };
}

export function formatReminderTime(r: Pick<ReminderSettings, 'hour' | 'minute'>): string {
  return formatMinutes(r.hour * 60 + r.minute);
}

/** How many upcoming weekday lunches get a reminder. */
export const REMINDER_COUNT = 5;

/** Storage key for the picks the scheduled reminders named. */
export const ANNOUNCED_KEY = 'nosh.personal.announced.v1';

/** windowKey → candidateKey ("dishId@restaurant") of the pick a reminder named. */
export type AnnouncedPicks = Record<string, string>;

export function parseAnnounced(raw: string | null): AnnouncedPicks {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: AnnouncedPicks = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'string') out[k] = x;
    return out;
  } catch {
    return {};
  }
}

export interface PlannedReminder {
  identifier: string;
  windowKey: string;
  /** When the notification fires (local time). */
  at: Date;
  title: string;
  body: string;
  /** candidateKey of the named pick, or null for the generic text. */
  announced: string | null;
}

export interface ReminderPlanInput {
  reminder: ReminderSettings;
  now: Date;
  /** Bundled data, or null when it is missing (generic text only). */
  data: PilotData | null;
  /** Restaurants just outside the area: only a pick already on screen can be at one (D070). */
  across?: readonly Restaurant[];
  seeds: readonly number[];
  events: readonly NoshEvent[];
  /** Dishes shown and picks named so far, so a dish rests for a week (D055). */
  shown?: ShownPicks;
  announced?: AnnouncedPicks;
  /** The data holds only what the user's limits leave: a lunch with nothing left gets no reminder (D064). */
  limited?: boolean;
  count?: number;
}

export const GENERIC_REMINDER = {
  title: 'Lunch is picked',
  body: "Today's dish is ready in Nosh. Tap to see it.",
} as const;

/**
 * Notification text for a pick: an inviting question from the dish's home
 * country (D046), then the dish, where, and until when.  Nothing else is claimed.
 */
export function reminderContent(c: Candidate | null): { title: string; body: string } {
  if (!c) return { ...GENERIC_REMINDER };
  const adj = countryAdjective(c.dish.country);
  return {
    title: adj ? `Feeling ${adj} today?` : 'Hungry for something good?',
    body: `${c.dish.name} at ${c.restaurant.name}, open till ${formatMinutes(c.openUntil)}. Open Nosh and slide to go.`,
  };
}

/** Monday–Friday, as Date.getDay() numbers. */
const FIRE_WEEKDAYS = new Set([1, 2, 3, 4, 5]);

/**
 * The reminders to schedule: the next `count` weekday reminder times still
 * ahead (Monday to Friday), skipping windows already answered (Go or Not
 * today).  Each is ranked with the inputs Today uses when opened at that
 * moment: that day, the default lunch time then, taste from seeds and
 * history, dishes shown in the past week, and the window's own passes.  Each
 * planned pick counts as shown for the lunches after it, so the week's
 * reminders name different dishes even if the app is never opened.  Empty when the reminder is off.
 */
export function planReminders(input: ReminderPlanInput): PlannedReminder[] {
  const { reminder: r, now, seeds, events } = input;
  const count = input.count ?? REMINDER_COUNT;
  if (!r.enabled) return [];
  const { hour, minute } = clampReminderTime(r.hour, r.minute);
  const taste = tasteInputs(seeds, events);
  const out: PlannedReminder[] = [];
  const seen = new Set<string>();
  const named = firedPicks(input.announced ?? {}, r, now); // the rest of `announced` is being replanned
  for (let i = 0; i < 14 && out.length < count; i += 1) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, minute, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    // Reminders fire Monday to Friday by the fire time's own day.  The pick is
    // ranked for the window Today shows at that moment (from 3 PM on, that is
    // the next day's lunch).
    if (!FIRE_WEEKDAYS.has(at.getDay())) continue;
    const lw = currentLunchWindow(at);
    if (seen.has(lw.key)) continue;
    seen.add(lw.key);
    const session = sessionFor(events, lw.key);
    const data = input.data && placesFor({ here: input.data, across: input.across ?? [], picks: input.shown?.[lw.key] ?? [] });
    const skip = data ? picksIn(data, session.skip) : session.skip;
    // Answered, or all three picks passed: nothing left to announce.
    if (session.state !== 'pick' || skip.length >= DECK_SIZE) continue;
    // A pick already on screen for this lunch stays.  If it cannot be ranked at
    // the reminder's time, the text is generic rather than naming another dish.
    const seenPicks = openPicks(input.shown ?? {}, lw.key, skip);
    const here = data ? picksIn(data, seenPicks) : seenPicks;
    // One that a limit chosen since leaves out makes way.
    const offered = (k: string) => data?.restaurants.some((r) => r.name === restaurantOf(k) && r.offers.some((o) => candidateKey(o.d, r.name) === k));
    const open = input.limited ? here.filter(offered) : here;
    const past = { shown: input.shown ?? {}, announced: named, events };
    const best = data
      ? topPick(
          data,
          {
            day: lw.day,
            minute: Math.max(lw.defaultMinute, lw.nowMinute),
            liked: taste.liked,
            tried: taste.tried,
            recent: recentDishes(lw.key, past),
            turn: { date: lw.date, ...pastPicks(lw.key, past) },
            skip,
            penalties: session.penalties,
          },
          open,
        )
      : undefined;
    if (data && input.limited && !best) continue;
    const top = best && (!open.length || open.includes(candidateKey(best.dishId, best.restaurant.name))) ? best : null;
    const announced = top ? candidateKey(top.dishId, top.restaurant.name) : null;
    if (announced) named[lw.key] = announced;
    out.push({
      identifier: `${REMINDER_ID_PREFIX}${lw.date}`,
      windowKey: lw.key,
      at,
      ...reminderContent(top),
      announced,
    });
  }
  return out;
}

/** When the reminder for a lunch window fires: that day, or the day before for a time from 3 PM on. */
export function fireTime(windowKey: string, r: ReminderSettings): Date {
  const [y, m, d] = windowKey.split('#')[0].split('-').map(Number);
  const { hour, minute } = clampReminderTime(r.hour, r.minute);
  return new Date(y, m - 1, hour * 60 + minute < LUNCH_WINDOW_END ? d : d - 1, hour, minute);
}

/** The picks whose reminder already fired, from the past RECENT_DAYS days. */
export function firedPicks(prev: AnnouncedPicks, r: ReminderSettings, now: Date): AnnouncedPicks {
  const today = localDate(now);
  return Object.fromEntries(
    Object.entries(prev).filter(([k]) => fireTime(k, r) <= now && daysBetween(k, today) <= RECENT_DAYS),
  );
}

/**
 * The announced picks after a reschedule: those already fired are kept for
 * RECENT_DAYS days (Today still leads with the named dish, and the dish rests
 * afterwards), and the new plan replaces everything still ahead.  A reminder
 * cancelled before it fired named nothing, so its pick is dropped.
 */
export function mergeAnnounced(
  prev: AnnouncedPicks,
  plan: readonly PlannedReminder[],
  r: ReminderSettings,
  now: Date,
): AnnouncedPicks {
  const out = firedPicks(prev, r, now);
  for (const p of plan) {
    if (p.announced) out[p.windowKey] = p.announced;
    else delete out[p.windowKey];
  }
  return out;
}

/** The parts of expo-notifications that scheduling uses (injected for tests). */
export interface NotificationsApi {
  getAllScheduledNotificationsAsync(): Promise<{ identifier: string }[]>;
  cancelScheduledNotificationAsync(identifier: string): Promise<void>;
  scheduleNotificationAsync(request: {
    identifier: string;
    content: { title: string; body: string; data: Record<string, unknown> };
    trigger: { type: 'date'; date: Date };
  }): Promise<string>;
}

/**
 * Replace Nosh's scheduled reminders with `plan`.  Safe to call repeatedly:
 * it cancels only Nosh's own identifiers and schedules per-window IDs, so a
 * window answered since the last plan simply loses its reminder.
 */
export async function applyReminders(api: NotificationsApi, plan: readonly PlannedReminder[]): Promise<number> {
  const scheduled = await api.getAllScheduledNotificationsAsync();
  for (const n of scheduled) {
    if (n.identifier.startsWith(REMINDER_ID_PREFIX)) {
      await api.cancelScheduledNotificationAsync(n.identifier);
    }
  }
  for (const p of plan) {
    await api.scheduleNotificationAsync({
      identifier: p.identifier,
      content: { title: p.title, body: p.body, data: { url: REMINDER_URL } },
      trigger: { type: 'date', date: p.at },
    });
  }
  return plan.length;
}
