/**
 * The check-in after lunch (D076): one local notification, an hour after the time of a
 * lunch the user slid to go for, asking whether they ate it.  Planning is pure.
 *
 * It exists only while a Go has no answer, so an undone slide keeps none and an
 * answer takes it away.  The five seconds in which a slide can be undone count as a Go
 * already, because the user may leave for a maps app before they are over and iOS then
 * stops this one; Undo cancels it.  Its ID is the lunch's, so there is never more than one.
 */

import { canAnswer, sessionFor, type MealSession, type NoshEvent } from './events';
import { daysBetween } from './recent';
import { REMINDER_URL, type NotificationsApi } from './reminder';
import { midSentence } from './taste/copy';

export const CHECK_IN_ID_PREFIX = 'nosh-ate-';
/** Minutes after the lunch time chosen for the pick. */
export const CHECK_IN_AFTER = 60;
/** An unanswered lunch is offered for this many days, and then left alone. */
export const ASK_DAYS = 7;

/** Whether Today still offers to answer this lunch. */
export const stillAsked = (windowKey: string, today: string) => daysBetween(windowKey, today) <= ASK_DAYS;

/** A slide whose undo is still running: Go is not saved yet. */
export interface OnWay {
  windowKey: string;
  dishName: string;
  /** The lunch time chosen for the pick. */
  minute: number;
}

export interface PlannedCheckIn {
  identifier: string;
  windowKey: string;
  at: Date;
  title: string;
  body: string;
}

/** When a lunch is asked about: always on its own day. */
function checkInTime(windowKey: string, minute: number): Date {
  const [y, m, d] = windowKey.split('#')[0].split('-').map(Number);
  return new Date(y, m - 1, d, 0, minute + CHECK_IN_AFTER);
}

export function planCheckIns(events: readonly NoshEvent[], now: Date, onWay: OnWay | null = null): PlannedCheckIn[] {
  const keys = new Set(events.flatMap((e) => (e.type === 'response' && e.action === 'go' ? [e.windowKey] : [])));
  if (onWay) keys.add(onWay.windowKey);
  return [...keys].flatMap((windowKey) => {
    const { go: saved, confirm } = sessionFor(events, windowKey);
    const go = saved ?? onWay;
    if (!go || confirm) return [];
    const at = checkInTime(windowKey, go.minute);
    if (at <= now) return []; // too late to ask: the pill on Today does
    return [
      {
        identifier: `${CHECK_IN_ID_PREFIX}${windowKey.split('#')[0]}`,
        windowKey,
        at,
        title: 'How was lunch?',
        body: `Did you eat the ${midSentence(go.dishName)}? Tap to tell Nosh.`,
      },
    ];
  });
}

/** What a tapped check-in opens: its question while there is one, else just Today. */
export function questionFor(session: MealSession, now: Date): string | null {
  const open = session.go !== null && !session.enjoy && session.confirm?.outcome !== 'didnt_go';
  return open && canAnswer(session.windowKey, now) ? session.windowKey : null;
}

/** Makes the scheduled check-ins those of `plan`.  Safe to repeat; it touches no other notification. */
export async function applyCheckIns(api: NotificationsApi, plan: readonly PlannedCheckIn[]): Promise<void> {
  const wanted = new Set(plan.map((p) => p.identifier));
  for (const { identifier } of await api.getAllScheduledNotificationsAsync()) {
    if (identifier.startsWith(CHECK_IN_ID_PREFIX) && !wanted.has(identifier)) await api.cancelScheduledNotificationAsync(identifier);
  }
  for (const p of plan) {
    await api.scheduleNotificationAsync({
      identifier: p.identifier,
      content: { title: p.title, body: p.body, data: { url: REMINDER_URL, ask: p.windowKey } },
      trigger: { type: 'date', date: p.at },
    });
  }
}
