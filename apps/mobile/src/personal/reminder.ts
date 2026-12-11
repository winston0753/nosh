/**
 * The weekday lunch reminder: a local notification scheduled on the phone
 * (expo-notifications), with no push server.  The schedule itself is a pure
 * helper so it can be tested without the native module.
 *
 * The notification does not name a dish: the pick is made when the app opens,
 * and D035 allows a dish-naming notification only with a meal area.
 */

export interface ReminderSettings {
  enabled: boolean;
  hour: number;
  minute: number;
}

export const DEFAULT_REMINDER: ReminderSettings = { enabled: false, hour: 11, minute: 45 };

/** expo-notifications weekday numbers: 1 = Sunday … 7 = Saturday.  Monday–Friday: */
export const WEEKDAYS = [2, 3, 4, 5, 6] as const;

export const REMINDER_ID_PREFIX = 'nosh-lunch-';
export const REMINDER_URL = '/personal';

export interface WeeklyTrigger {
  identifier: string;
  weekday: number;
  hour: number;
  minute: number;
}

export function clampReminderTime(hour: number, minute: number): { hour: number; minute: number } {
  let total = Math.round(hour * 60 + minute);
  total = ((total % 1440) + 1440) % 1440;
  return { hour: Math.floor(total / 60), minute: total % 60 };
}

/** Shift the reminder time by `delta` minutes, wrapping around midnight. */
export function shiftReminder(r: ReminderSettings, delta: number): ReminderSettings {
  return { ...r, ...clampReminderTime(r.hour, r.minute + delta) };
}

/** The weekly triggers to schedule; empty when the reminder is off. */
export function weekdayReminderTriggers(r: ReminderSettings): WeeklyTrigger[] {
  if (!r.enabled) return [];
  const { hour, minute } = clampReminderTime(r.hour, r.minute);
  return WEEKDAYS.map((weekday) => ({
    identifier: `${REMINDER_ID_PREFIX}${weekday}`,
    weekday,
    hour,
    minute,
  }));
}

export function formatReminderTime(r: Pick<ReminderSettings, 'hour' | 'minute'>): string {
  const h = r.hour % 12 || 12;
  return `${h}:${String(r.minute).padStart(2, '0')} ${r.hour < 12 ? 'AM' : 'PM'}`;
}

/** The parts of expo-notifications that scheduling uses (injected for tests). */
export interface NotificationsApi {
  getAllScheduledNotificationsAsync(): Promise<{ identifier: string }[]>;
  cancelScheduledNotificationAsync(identifier: string): Promise<void>;
  scheduleNotificationAsync(request: {
    identifier: string;
    content: { title: string; body: string; data: Record<string, unknown> };
    trigger: { type: 'weekly'; weekday: number; hour: number; minute: number };
  }): Promise<string>;
}

/**
 * Replace Nosh's scheduled reminders with the ones `r` asks for.  Safe to call
 * repeatedly: it cancels only Nosh's own identifiers and schedules fixed IDs.
 */
export async function applyReminder(api: NotificationsApi, r: ReminderSettings): Promise<number> {
  const scheduled = await api.getAllScheduledNotificationsAsync();
  for (const n of scheduled) {
    if (n.identifier.startsWith(REMINDER_ID_PREFIX)) {
      await api.cancelScheduledNotificationAsync(n.identifier);
    }
  }
  const triggers = weekdayReminderTriggers(r);
  for (const t of triggers) {
    await api.scheduleNotificationAsync({
      identifier: t.identifier,
      content: {
        title: 'Lunch is picked',
        body: "Today's dish is ready in Nosh. Tap to see it.",
        data: { url: REMINDER_URL },
      },
      trigger: { type: 'weekly', weekday: t.weekday, hour: t.hour, minute: t.minute },
    });
  }
  return triggers.length;
}
