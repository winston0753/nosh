/**
 * Keeps the check-in after lunch in step with the history and its switch.  It runs at
 * once, from the slide on, not after a pause like the reminders: the user often leaves for
 * a maps app right away, and iOS may then stop this one.  It never asks for permission.
 */

import { useEffect, useState } from 'react';
import { applyCheckIns, planCheckIns } from './checkIn';
import { hasNotificationPermission, notificationsApi, onReminderPermissionGranted } from './notifications';
import { usePersonal } from './PersonalProvider';
import { enqueueReminderWork, reminderEpoch } from './reminderQueue';

export function useCheckInSync(): void {
  const { ready, settings, events, onWay } = usePersonal();
  const { askAfter } = settings;
  const [permissionTick, setPermissionTick] = useState(0);
  useEffect(() => onReminderPermissionGranted(() => setPermissionTick((n) => n + 1)), []);

  useEffect(() => {
    if (!ready) return;
    let newest = true;
    const epoch = reminderEpoch();
    enqueueReminderWork(async () => {
      const allowed = askAfter && (await hasNotificationPermission());
      // A later run has newer events, and after Erase there is nothing to ask about.
      if (!newest || epoch !== reminderEpoch()) return;
      await applyCheckIns(notificationsApi, allowed ? planCheckIns(events, new Date(), onWay) : []);
    }).catch(() => console.warn('Nosh: could not schedule the question after lunch.'));
    return () => {
      newest = false;
    };
  }, [ready, askAfter, events, onWay, permissionTick]);
}
