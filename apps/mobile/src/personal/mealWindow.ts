/**
 * The lunch meal window on the phone's own clock.  One window per calendar
 * day, keyed "YYYY-MM-DD#lunch".
 *
 * Times offered match the prototype: 11:00 AM to 2:30 PM in 15-minute steps.
 * Before 3:00 PM the window is today's lunch; after that it is tomorrow's.
 */

import { DAY_KEYS, type DayKey } from './types';

export const LUNCH_FIRST_SLOT = 11 * 60; // 11:00
export const LUNCH_LAST_SLOT = 14 * 60 + 30; // 14:30
export const LUNCH_WINDOW_END = 15 * 60; // 15:00: after this, the next window is tomorrow
export const DEFAULT_LUNCH_MINUTE = 12 * 60 + 15; // 12:15, the prototype's default
export const SLOT_STEP = 15;

export interface LunchWindow {
  /** "YYYY-MM-DD#lunch" in local time. */
  key: string;
  /** Local calendar date "YYYY-MM-DD". */
  date: string;
  day: DayKey;
  isToday: boolean;
  /** Suggested lunch time for this window, minutes after midnight. */
  defaultMinute: number;
  /** The first slot that has not passed, or the last slot once all have. */
  earliestMinute: number;
  /** The time now for today's lunch, 0 for tomorrow's: a restaurant must be open at the later of this and the lunch time. */
  nowMinute: number;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function localDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function lunchSlots(from: number = LUNCH_FIRST_SLOT): number[] {
  const out: number[] = [];
  for (let m = from; m <= LUNCH_LAST_SLOT; m += SLOT_STEP) out.push(m);
  return out;
}

/** The current lunch window, or the next one once today's has ended. */
export function currentLunchWindow(now: Date): LunchWindow {
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins < LUNCH_WINDOW_END) {
    const inSlots = mins >= LUNCH_FIRST_SLOT && mins <= LUNCH_LAST_SLOT;
    const rounded = Math.round(mins / SLOT_STEP) * SLOT_STEP;
    const defaultMinute = inSlots
      ? Math.min(Math.max(rounded, LUNCH_FIRST_SLOT), LUNCH_LAST_SLOT)
      : mins > LUNCH_LAST_SLOT
        ? LUNCH_LAST_SLOT
        : DEFAULT_LUNCH_MINUTE;
    const date = localDate(now);
    return {
      key: `${date}#lunch`,
      date,
      day: DAY_KEYS[now.getDay()],
      isToday: true,
      defaultMinute,
      earliestMinute: Math.min(Math.max(Math.ceil(mins / SLOT_STEP) * SLOT_STEP, LUNCH_FIRST_SLOT), LUNCH_LAST_SLOT),
      nowMinute: mins,
    };
  }
  // Noon tomorrow avoids daylight-saving edge cases at midnight.
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0);
  const date = localDate(tomorrow);
  return {
    key: `${date}#lunch`,
    date,
    day: DAY_KEYS[tomorrow.getDay()],
    isToday: false,
    defaultMinute: DEFAULT_LUNCH_MINUTE,
    earliestMinute: LUNCH_FIRST_SLOT,
    nowMinute: 0,
  };
}
