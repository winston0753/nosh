/** The weekday lunch reminder schedule (pure helper and its idempotent application). */

import {
  applyReminder,
  DEFAULT_REMINDER,
  formatReminderTime,
  shiftReminder,
  weekdayReminderTriggers,
  type NotificationsApi,
} from '../reminder';

function fakeApi(existing: string[] = []) {
  const scheduled = new Map<string, unknown>(existing.map((id) => [id, {}]));
  const api: NotificationsApi = {
    getAllScheduledNotificationsAsync: async () => [...scheduled.keys()].map((identifier) => ({ identifier })),
    cancelScheduledNotificationAsync: async (id) => {
      scheduled.delete(id);
    },
    scheduleNotificationAsync: async (req) => {
      scheduled.set(req.identifier, req);
      return req.identifier;
    },
  };
  return { api, scheduled };
}

describe('reminder schedule', () => {
  it('defaults to 11:45, off until the user turns it on', () => {
    expect(DEFAULT_REMINDER).toEqual({ enabled: false, hour: 11, minute: 45 });
    expect(weekdayReminderTriggers(DEFAULT_REMINDER)).toEqual([]);
    expect(formatReminderTime(DEFAULT_REMINDER)).toBe('11:45 AM');
  });

  it('schedules Monday to Friday (expo weekdays 2–6) at the chosen time', () => {
    const t = weekdayReminderTriggers({ enabled: true, hour: 11, minute: 45 });
    expect(t.map((x) => x.weekday)).toEqual([2, 3, 4, 5, 6]);
    expect(t.every((x) => x.hour === 11 && x.minute === 45)).toBe(true);
    expect(new Set(t.map((x) => x.identifier)).size).toBe(5);
  });

  it('shifts the time in steps and wraps around midnight', () => {
    expect(shiftReminder({ enabled: true, hour: 11, minute: 45 }, 15)).toEqual({ enabled: true, hour: 12, minute: 0 });
    expect(shiftReminder({ enabled: true, hour: 0, minute: 0 }, -15)).toEqual({ enabled: true, hour: 23, minute: 45 });
    expect(formatReminderTime({ hour: 12, minute: 5 })).toBe('12:05 PM');
    expect(formatReminderTime({ hour: 0, minute: 30 })).toBe('12:30 AM');
  });
});

describe('applyReminder', () => {
  it('replaces only Nosh reminders and is safe to repeat', async () => {
    const { api, scheduled } = fakeApi(['someone-else', 'nosh-lunch-2']);
    expect(await applyReminder(api, { enabled: true, hour: 11, minute: 45 })).toBe(5);
    expect(await applyReminder(api, { enabled: true, hour: 12, minute: 0 })).toBe(5);
    expect([...scheduled.keys()].sort()).toEqual(
      ['nosh-lunch-2', 'nosh-lunch-3', 'nosh-lunch-4', 'nosh-lunch-5', 'nosh-lunch-6', 'someone-else'],
    );
    const monday = scheduled.get('nosh-lunch-2') as { trigger: { hour: number; minute: number }; content: { data: { url: string } } };
    expect(monday.trigger).toMatchObject({ hour: 12, minute: 0 });
    expect(monday.content.data.url).toBe('/personal');
  });

  it('turning it off cancels every Nosh reminder', async () => {
    const { api, scheduled } = fakeApi(['someone-else']);
    await applyReminder(api, { enabled: true, hour: 11, minute: 45 });
    expect(await applyReminder(api, { enabled: false, hour: 11, minute: 45 })).toBe(0);
    expect([...scheduled.keys()]).toEqual(['someone-else']);
  });
});
