/**
 * Local notifications do not exist in a browser. This one keeps the list of what is scheduled, which a test can
 * read, and lets a test tap one. None ever shows by itself. Only what the app uses is here.
 */

import type { NotificationRequestInput, NotificationResponse } from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { KEYS, offer, type NotificationPermission, type ScheduledNotification } from '../bridge';

export const SchedulableTriggerInputTypes = { DATE: 'date' } as const;

const list = (): ScheduledNotification[] => JSON.parse(localStorage.getItem(KEYS.scheduled) ?? '[]');
const save = (all: ScheduledNotification[]) => localStorage.setItem(KEYS.scheduled, JSON.stringify(all));
const permission = () => (localStorage.getItem(KEYS.permission) ?? 'undecided') as NotificationPermission;
const permissions = () => ({ granted: permission() === 'granted', canAskAgain: permission() === 'undecided', status: permission(), expires: 'never' });

export const getPermissionsAsync = async () => permissions();
/** iOS shows its question once; the test chose the answer beforehand (granted unless it said otherwise). */
export async function requestPermissionsAsync() {
  if (permission() === 'undecided') localStorage.setItem(KEYS.permission, localStorage.getItem(KEYS.answer) ?? 'granted');
  return permissions();
}

export const getAllScheduledNotificationsAsync = async () => list().map((n) => ({ ...n, trigger: { type: 'date', value: n.at } }));
export const cancelScheduledNotificationAsync = async (id: string) => save(list().filter((n) => n.identifier !== id));
export async function scheduleNotificationAsync({ identifier = crypto.randomUUID(), content, trigger }: NotificationRequestInput) {
  const at = new Date((trigger as { date: Date | number }).date).getTime();
  save([...list().filter((n) => n.identifier !== identifier), { identifier, content: content as ScheduledNotification['content'], at }]);
  return identifier;
}

export const setNotificationHandler = () => undefined;

let last: NotificationResponse | null = null;
const listeners = new Set<() => void>();
offer({
  tapNotification(identifier) {
    const n = list().find((one) => one.identifier === identifier);
    if (!n) throw new Error(`Nothing is scheduled as "${identifier}".`);
    save(list().filter((one) => one !== n && one.identifier !== identifier));
    last = { actionIdentifier: 'default', notification: { date: n.at, request: { identifier, content: n.content, trigger: null } } } as unknown as NotificationResponse;
    listeners.forEach((fn) => fn());
  },
});
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const useLastNotificationResponse = () => useSyncExternalStore(subscribe, () => last, () => last);
