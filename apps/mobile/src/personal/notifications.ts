/** expo-notifications glue for the local lunch reminders (no push server). */

import * as Notifications from 'expo-notifications';
import { applyCheckIns } from './checkIn';
import { applyReminders, type NotificationsApi, type ReminderSettings } from './reminder';
import { enqueueReminderWork } from './reminderQueue';

export const notificationsApi: NotificationsApi = {
  getAllScheduledNotificationsAsync: () => Notifications.getAllScheduledNotificationsAsync(),
  cancelScheduledNotificationAsync: (id) => Notifications.cancelScheduledNotificationAsync(id),
  scheduleNotificationAsync: (req) =>
    Notifications.scheduleNotificationAsync({
      identifier: req.identifier,
      content: req.content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: req.trigger.date,
      },
    }),
};

/** Ask iOS for permission only when needed; never re-prompt after a refusal. */
export async function ensureNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  return asked.granted;
}

/** Listeners told when the reminder permission was granted (the planner then reschedules). */
const permissionListeners = new Set<() => void>();

export function onReminderPermissionGranted(fn: () => void): () => void {
  permissionListeners.add(fn);
  return () => {
    permissionListeners.delete(fn);
  };
}

/**
 * Check (and, if `askPermission`, request) permission for the reminder.  When
 * it is off or refused, Nosh's reminders are cancelled and false is returned
 * for a refusal.  The reminders themselves are planned and scheduled by
 * useReminderSync, which reruns when settings or history change.
 */
export async function syncReminder(r: ReminderSettings, askPermission: boolean): Promise<boolean> {
  if (r.enabled) {
    const ok = askPermission
      ? await ensureNotificationPermission()
      : (await Notifications.getPermissionsAsync()).granted;
    if (ok) {
      permissionListeners.forEach((fn) => fn());
      return true;
    }
  }
  await enqueueReminderWork(() => applyReminders(notificationsApi, []));
  return !r.enabled;
}

/** Whether notifications may be shown, without prompting. */
export async function hasNotificationPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Before Erase: no question may come about a lunch that is gone. */
export const cancelCheckIns = () => enqueueReminderWork(() => applyCheckIns(notificationsApi, []));

let handlerSet = false;
/** Show the reminder even if the app is open. */
export function setForegroundHandler(): void {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}
