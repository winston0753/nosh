/** expo-notifications glue for the local lunch reminder (no push server). */

import * as Notifications from 'expo-notifications';
import { applyReminder, type NotificationsApi, type ReminderSettings } from './reminder';

export const notificationsApi: NotificationsApi = {
  getAllScheduledNotificationsAsync: () => Notifications.getAllScheduledNotificationsAsync(),
  cancelScheduledNotificationAsync: (id) => Notifications.cancelScheduledNotificationAsync(id),
  scheduleNotificationAsync: (req) =>
    Notifications.scheduleNotificationAsync({
      identifier: req.identifier,
      content: req.content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: req.trigger.weekday,
        hour: req.trigger.hour,
        minute: req.trigger.minute,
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

/** Schedule (or cancel) the weekday reminder.  Returns false when permission is missing. */
export async function syncReminder(r: ReminderSettings, askPermission: boolean): Promise<boolean> {
  if (r.enabled) {
    const ok = askPermission
      ? await ensureNotificationPermission()
      : (await Notifications.getPermissionsAsync()).granted;
    if (!ok) {
      await applyReminder(notificationsApi, { ...r, enabled: false });
      return false;
    }
  }
  await applyReminder(notificationsApi, r);
  return true;
}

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
