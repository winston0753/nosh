/**
 * The lunch reminders with the server's picks.  Only a lunch whose session is open has
 * a pick, so only that one is named; the other days get the general words.  Pure.
 */

import type { NoshEvent } from '../personal/events';
import type { Candidate } from '../personal/rank';
import { fireTime, planReminders, reminderContent, type PlannedReminder, type ReminderSettings } from '../personal/reminder';

/** The lunch's reminder has come: the pick it named stays (D070).  There is none at weekends. */
export function reminderCame(windowKey: string, r: ReminderSettings, now: Date): boolean {
  const at = fireTime(windowKey, r);
  return r.enabled && at.getDay() % 6 !== 0 && at <= now;
}

export interface ServerReminderInput {
  reminder: ReminderSettings;
  now: Date;
  /** `ServerToday`'s: a lunch answered with Go or Not today gets no reminder. */
  events: readonly NoshEvent[];
  /** The lunch whose session is open. */
  open: {
    windowKey: string;
    /** Its pick, waiting for an answer; null when it is not known. */
    pick: Candidate | null;
    /** Nothing fits, or all three were passed: there is nothing to announce. */
    nothing: boolean;
  } | null;
  count?: number;
}

export function pickText(c: Candidate): { title: string; body: string } {
  const text = reminderContent(c);
  // 0: the server could not say when it closes.
  return c.openUntil > 0 ? text : { ...text, body: `${c.dish.name} at ${c.restaurant.name}. Open Nosh and slide to go.` };
}

export function serverReminders({ reminder, now, events, open, count }: ServerReminderInput): PlannedReminder[] {
  // Without data the plan has the days and the general words.
  return planReminders({ reminder, now, data: null, seeds: [], events, ...(count !== undefined && { count }) })
    .filter((p) => !(open?.nothing && p.windowKey === open.windowKey))
    .map((p) => (open?.pick && p.windowKey === open.windowKey ? { ...p, ...pickText(open.pick) } : p));
}
