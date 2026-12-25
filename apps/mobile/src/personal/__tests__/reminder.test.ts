/** The lunch reminders: per-window plans that name the pick, and their idempotent application. */

import { pilotFixture } from '../__fixtures__/pilotFixture';
import { countryAdjective } from '../countries';
import { eventIds, type NoshEvent } from '../events';
import { rankLunch } from '../rank';
import {
  applyReminders,
  DEFAULT_REMINDER,
  formatReminderTime,
  GENERIC_REMINDER,
  mergeAnnounced,
  parseAnnounced,
  planReminders,
  reminderContent,
  shiftReminder,
  type NotificationsApi,
  type ReminderSettings,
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

type Scheduled = { content: { title: string; body: string; data: { url: string } }; trigger: { type: string; date: Date } };

const ON: ReminderSettings = { enabled: true, hour: 11, minute: 45 };
// Mon 14 Dec 2026, local time.  The fixture's restaurants are open on Mondays only.
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const plan = (now: Date, events: NoshEvent[] = [], reminder = ON) =>
  planReminders({ reminder, now, data: pilotFixture, seeds: [], events });

describe('reminder settings', () => {
  it('defaults to 11:45, off until the user turns it on', () => {
    expect(DEFAULT_REMINDER).toEqual({ enabled: false, hour: 11, minute: 45 });
    expect(formatReminderTime(DEFAULT_REMINDER)).toBe('11:45 AM');
  });

  it('shifts the time in steps and wraps around midnight', () => {
    expect(shiftReminder({ enabled: true, hour: 11, minute: 45 }, 15)).toEqual({ enabled: true, hour: 12, minute: 0 });
    expect(shiftReminder({ enabled: true, hour: 0, minute: 0 }, -15)).toEqual({ enabled: true, hour: 23, minute: 45 });
    expect(formatReminderTime({ hour: 12, minute: 5 })).toBe('12:05 PM');
    expect(formatReminderTime({ hour: 0, minute: 30 })).toBe('12:30 AM');
  });
});

describe('planReminders', () => {
  it('plans nothing when the reminder is off', () => {
    expect(plan(at(14, 9), [], DEFAULT_REMINDER)).toEqual([]);
  });

  it('covers the next five weekday lunches, skipping weekends, with per-window IDs', () => {
    const p = plan(at(14, 9));
    expect(p.map((x) => x.identifier)).toEqual([
      'nosh-lunch-2026-12-14',
      'nosh-lunch-2026-12-15',
      'nosh-lunch-2026-12-16',
      'nosh-lunch-2026-12-17',
      'nosh-lunch-2026-12-18',
    ]);
    expect(p[0].at).toEqual(at(14, 11, 45));
    expect(p[0].windowKey).toBe('2026-12-14#lunch');
  });

  it('only plans future times: after today’s reminder, today is left out and next Monday joins', () => {
    const p = plan(at(14, 12));
    expect(p[0].identifier).toBe('nosh-lunch-2026-12-15');
    expect(p.at(-1)?.identifier).toBe('nosh-lunch-2026-12-21');
    expect(p.every((x) => x.at.getTime() > at(14, 12).getTime())).toBe(true);
    // From Saturday, the first is Monday.
    expect(plan(at(19, 9))[0].identifier).toBe('nosh-lunch-2026-12-21');
  });

  it('fires Monday to Friday for a reminder at 3 PM or later, ranking the lunch Today shows then (the next day)', () => {
    const p = plan(at(14, 9), [], { enabled: true, hour: 16, minute: 0 });
    expect(p.map((x) => [x.at.getDay(), x.at.getDate(), x.at.getHours()])).toEqual([
      [1, 14, 16],
      [2, 15, 16],
      [3, 16, 16],
      [4, 17, 16],
      [5, 18, 16],
    ]);
    // At 4 PM Today already shows the next day's lunch; Friday's names Saturday's.
    expect(p.map((x) => x.windowKey)).toEqual([
      '2026-12-15#lunch',
      '2026-12-16#lunch',
      '2026-12-17#lunch',
      '2026-12-18#lunch',
      '2026-12-19#lunch',
    ]);
    // Sunday at 4 PM is not a reminder day, even though it would name Monday's lunch.
    expect(plan(at(20, 9), [], { enabled: true, hour: 16, minute: 0 })[0].at).toEqual(at(21, 16));
  });

  it('names the pick Today would show first, with no invented facts', () => {
    const [monday] = plan(at(14, 9));
    const top = rankLunch(pilotFixture, { day: 'mon', minute: 735, liked: [], tried: [], skip: [], penalties: {} })
      .candidates[0];
    expect(monday.title).toBe(`Feeling ${countryAdjective(top.dish.country)} today?`);
    expect(monday.body).toBe(
      `${top.dish.name} at ${top.restaurant.name}, open till 2:00 PM. Open Nosh and slide to go.`,
    );
    expect(monday.announced).toBe(`${top.dishId}@${top.restaurant.name}`);
  });

  it('asks a neutral question when the home country has no adjective', () => {
    const [monday] = plan(at(14, 9));
    const top = rankLunch(pilotFixture, { day: 'mon', minute: 735, liked: [], tried: [], skip: [], penalties: {} })
      .candidates[0];
    const odd = { ...top, dish: { ...top.dish, country: 'Atlantis' } };
    expect(reminderContent(odd).title).toBe('Hungry for something good?');
    expect(monday.title).not.toContain('null');
    expect(countryAdjective('Thailand')).toBe('Thai');
    expect(countryAdjective('North Korea')).toBe('Korean');
  });

  it('falls back to the generic text when no restaurant is open that day', () => {
    const tuesday = plan(at(14, 9))[1];
    expect({ title: tuesday.title, body: tuesday.body }).toEqual(GENERIC_REMINDER);
    expect(tuesday.announced).toBeNull();
    expect(reminderContent(null)).toEqual(GENERIC_REMINDER);
    // No data at all: still a reminder, generic.
    const noData = planReminders({ reminder: ON, now: at(14, 9), data: null, seeds: [], events: [] });
    expect(noData[0].title).toBe(GENERIC_REMINDER.title);
  });

  it('skips a window already answered with Go or Not today, and uses passes for an open one', () => {
    const wk = '2026-12-14#lunch';
    const notToday: NoshEvent = {
      id: eventIds.toggle(wk, 'not_today', 0), at: '2026-12-14T17:00:00Z', type: 'response', windowKey: wk,
      action: 'not_today', dishId: null, restaurant: null,
    };
    expect(plan(at(14, 9), [notToday])[0].identifier).toBe('nosh-lunch-2026-12-15');

    const first = plan(at(14, 9))[0];
    const [dishId, restaurant] = (first.announced as string).split('@');
    const pass: NoshEvent = {
      id: eventIds.another(wk, 0, Number(dishId), restaurant), at: '2026-12-14T17:00:00Z', type: 'response',
      windowKey: wk, action: 'another', dishId: Number(dishId), restaurant,
    };
    const after = plan(at(14, 9), [pass])[0];
    expect(after.identifier).toBe('nosh-lunch-2026-12-14');
    expect(after.announced).not.toBe(first.announced);
  });
});

describe('applyReminders', () => {
  it('replaces only Nosh reminders (old weekly IDs too) and is safe to repeat', async () => {
    const { api, scheduled } = fakeApi(['someone-else', 'nosh-lunch-2']);
    const p = plan(at(14, 9));
    expect(await applyReminders(api, p)).toBe(5);
    expect(await applyReminders(api, p)).toBe(5);
    expect([...scheduled.keys()].sort()).toEqual([...p.map((x) => x.identifier), 'someone-else'].sort());
    const monday = scheduled.get('nosh-lunch-2026-12-14') as Scheduled;
    expect(monday.trigger).toEqual({ type: 'date', date: at(14, 11, 45) });
    expect(monday.content.data.url).toBe('/personal');
    expect(monday.content.title).toBe(p[0].title);
  });

  it('an empty plan (off, or answered) cancels every Nosh reminder', async () => {
    const { api, scheduled } = fakeApi(['someone-else']);
    await applyReminders(api, plan(at(14, 9)));
    expect(await applyReminders(api, [])).toBe(0);
    expect([...scheduled.keys()]).toEqual(['someone-else']);
  });
});

describe('announced picks', () => {
  it('keeps fired windows for today, keeps the past week (those dishes rest), replaces planned ones, drops older', () => {
    const p = plan(at(14, 12)); // today's reminder already fired
    const prev = { '2026-12-14#lunch': '10@Alpha Kitchen', '2026-12-07#lunch': '1@Week', '2026-12-06#lunch': '2@Old', '2026-12-15#lunch': 'stale' };
    const next = mergeAnnounced(prev, p, ON, at(14, 12));
    expect(next['2026-12-14#lunch']).toBe('10@Alpha Kitchen');
    expect(next['2026-12-07#lunch']).toBe('1@Week');
    expect(next['2026-12-06#lunch']).toBeUndefined();
    expect(next['2026-12-15#lunch']).toBeUndefined(); // Tuesday has no pick: generic
  });

  it('parses only a string map', () => {
    expect(parseAnnounced(null)).toEqual({});
    expect(parseAnnounced('nope')).toEqual({});
    expect(parseAnnounced('[1]')).toEqual({});
    expect(parseAnnounced('{"a":"1@R","b":2}')).toEqual({ a: '1@R' });
  });
});
