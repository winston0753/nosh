/**
 * Keeps the scheduled lunch reminders in step with settings and history: on
 * app start, and (debounced) whenever the reminder, taste seeds, events, shown dishes or the
 * lunch window change.  Work runs on the shared serial reminder queue; each
 * run is idempotent.
 *
 * Order matters: the picks a run will announce are saved first, and the
 * notifications are scheduled only if that save worked, so a notification
 * never names a dish Today would not lead with.  With the reminder off or no
 * permission, the picks still ahead are cleared; those already named stay for
 * a week so their dishes rest (D055).  A run started before Erase
 * writes nothing.
 */

import { useEffect, useRef, useState } from 'react';
import { isLimited } from './limits';
import { hasNotificationPermission, notificationsApi, onReminderPermissionGranted } from './notifications';
import { usePersonal } from './PersonalProvider';
import { applyReminders, mergeAnnounced, planReminders } from './reminder';
import { enqueueReminderWork, reminderEpoch } from './reminderQueue';

const DEBOUNCE_MS = 1000;

export function useReminderSync(): void {
  const { ready, holding, data, across, settings, events, lunch, announced, saveAnnounced, shown } = usePersonal();
  const [permissionTick, setPermissionTick] = useState(0);
  const latest = useRef({ announced, saveAnnounced });
  useEffect(() => {
    latest.current = { announced, saveAnnounced };
  });

  useEffect(() => onReminderPermissionGranted(() => setPermissionTick((n) => n + 1)), []);

  const { reminder, seeds } = settings;
  const limited = isLimited(settings.limits);
  useEffect(() => {
    // While Today waits for the phone's position, a plan would name a pick before Today does.
    if (!ready || holding) return;
    const timer = setTimeout(() => {
      const epoch = reminderEpoch();
      enqueueReminderWork(async () => {
        const now = new Date();
        const allowed = reminder.enabled && (await hasNotificationPermission());
        const { announced: prev, saveAnnounced: save } = latest.current;
        const plan = allowed
          ? planReminders({ reminder, now, data: data.ok ? data.data : null, across, limited, seeds, events, shown, announced: prev })
          : [];
        if (epoch !== reminderEpoch()) return; // erased meanwhile
        const next = mergeAnnounced(prev, plan, reminder, now);
        if (JSON.stringify(next) !== JSON.stringify(prev)) {
          try {
            await save(next);
          } catch {
            // Not saved: leave the schedule as it was rather than announce a
            // dish Today would not show first.  No personal data in the log.
            console.warn('Nosh: could not save the reminder picks; reminders not rescheduled.');
            return;
          }
        }
        if (epoch !== reminderEpoch()) return;
        await applyReminders(notificationsApi, plan);
      }).catch(() => {
        console.warn('Nosh: could not schedule the lunch reminders.');
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [ready, holding, data, across, limited, reminder, seeds, events, shown, lunch.key, permissionTick]);
}
