/** The question an hour after lunch, and the note on holidays (D077).  Invented data only. */

import React, { useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { applyCheckIns, planCheckIns, questionFor, stillAsked } from '../checkIn';
import { eventIds, memoryStorage, sessionFor, type EventDraft, type KeyValueStorage, type NoshEvent } from '../events';
import { holidayOn } from '../holidays';
import { PersonalProvider, usePersonal, type PersonalContextValue } from '../PersonalProvider';
import { applyReminders, type NotificationsApi } from '../reminder';
import { bumpReminderEpoch } from '../reminderQueue';
import { parseSettings, SETTINGS_KEY } from '../settings';
import { useCheckInSync } from '../useCheckInSync';

let mockPermission = true;
let mockGranted: (() => void) | undefined;
const mockScheduled = new Map<string, { content: { body: string; data: object }; trigger: { date: Date } }>();
jest.mock('../notifications', () => ({
  hasNotificationPermission: async () => mockPermission,
  onReminderPermissionGranted: (fn: () => void) => {
    mockGranted = fn;
    return () => undefined;
  },
  notificationsApi: {
    getAllScheduledNotificationsAsync: async () => [...mockScheduled.keys()].map((identifier) => ({ identifier })),
    cancelScheduledNotificationAsync: async (id: string) => void mockScheduled.delete(id),
    scheduleNotificationAsync: async (req: { identifier: string; content: never; trigger: never }) => {
      mockScheduled.set(req.identifier, req);
      return req.identifier;
    },
  },
}));

const WK = '2026-12-14#lunch';
const at = (hour: number, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute);
const go = (windowKey = WK, minute = 735): EventDraft => ({
  id: eventIds.go(windowKey), type: 'response', windowKey, action: 'go', dishId: 10, restaurant: 'Alpha Kitchen',
  pick: { dishId: 10, dishName: 'Lamb tikka masala', restaurant: 'Alpha Kitchen', address: 'x', website: null, price: null, why: 'x', isNew: true, minute },
});
const event = (d: EventDraft) => ({ at: '', ...d }) as NoshEvent;
const answer = (outcome: 'ate_pick' | 'didnt_go'): NoshEvent => ({
  id: eventIds.confirm(WK), at: '', type: 'confirm', windowKey: WK, outcome, dishId: 10, dishName: 'x', restaurant: 'x', isNew: true, firstPick: true,
});

describe('the plan', () => {
  it('asks once, an hour after the time chosen for the pick, on the lunch’s own day', () => {
    const [p, ...more] = planCheckIns([event(go())], at(11));
    expect(more).toEqual([]);
    expect(p).toMatchObject({ identifier: 'nosh-ate-2026-12-14', at: at(13, 15), title: 'How was lunch?', body: 'Did you eat the lamb tikka masala? Tap to tell Nosh.' });
    expect(planCheckIns([event(go('2026-12-15#lunch', 870))], at(18))[0].at).toEqual(at(15, 30, 15)); // gone for the evening before
  });

  it('asks nothing without a Go, after an answer, or once its time has passed', () => {
    const pass = event({ ...go(), id: 'p', action: 'another', pick: undefined } as EventDraft);
    expect(planCheckIns([pass], at(11))).toEqual([]);
    expect(planCheckIns([event(go()), answer('ate_pick')], at(11))).toEqual([]);
    expect(planCheckIns([event(go()), answer('didnt_go')], at(11))).toEqual([]);
    expect(planCheckIns([event(go())], at(13, 15))).toEqual([]);
    expect(planCheckIns([event(go())], at(9, 0, 15))).toEqual([]);
  });

  it('a tap opens the question only while there is one', () => {
    const session = (...more: NoshEvent[]) => sessionFor([event(go()), ...more], WK);
    expect(questionFor(session(), at(14))).toBe(WK);
    expect(questionFor(session(answer('ate_pick')), at(14))).toBe(WK); // "Did you enjoy it?" is still open
    expect(questionFor(session(answer('ate_pick'), { id: 'e', at: '', type: 'enjoy', windowKey: WK, enjoyed: null }), at(14))).toBeNull();
    expect(questionFor(session(answer('didnt_go')), at(14))).toBeNull();
    expect(questionFor(session(), at(14, 0, 13))).toBeNull();
    expect(questionFor(sessionFor([], WK), at(14))).toBeNull();
  });

  it('an unanswered lunch is offered for seven days', () => {
    expect([stillAsked(WK, '2026-12-14'), stillAsked(WK, '2026-12-21'), stillAsked(WK, '2026-12-22')]).toEqual([true, true, false]);
  });

  it('and the lunch reminders leave each other alone', async () => {
    const ids = new Set(['nosh-lunch-2026-12-15', 'nosh-ate-2026-12-01', 'other']);
    const api: NotificationsApi = {
      getAllScheduledNotificationsAsync: async () => [...ids].map((identifier) => ({ identifier })),
      cancelScheduledNotificationAsync: async (id) => void ids.delete(id),
      scheduleNotificationAsync: async ({ identifier }) => (ids.add(identifier), identifier),
    };
    const plan = planCheckIns([event(go())], at(11));
    await applyCheckIns(api, plan);
    await applyCheckIns(api, plan);
    expect([...ids].sort()).toEqual(['nosh-ate-2026-12-14', 'nosh-lunch-2026-12-15', 'other']);
    await applyReminders(api, []);
    expect([...ids].sort()).toEqual(['nosh-ate-2026-12-14', 'other']);
  });
});

describe('on the phone', () => {
  let ctx: PersonalContextValue;
  let screen: ReactTestRenderer;
  function Probe() {
    const value = usePersonal();
    useEffect(() => {
      ctx = value;
    });
    useCheckInSync();
    return null;
  }
  const calm = async () => {
    for (let i = 0; i < 12; i += 1) await act(async () => undefined);
  };
  async function open(storage: KeyValueStorage = memoryStorage({ [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [] }) })) {
    await act(async () => {
      screen = create(
        <PersonalProvider data={{ ok: true, data: pilotFixture }} storage={storage} clock={() => new Date()}>
          <Probe />
        </PersonalProvider>,
      );
    });
    await calm();
  }
  const run = async (fn: () => Promise<unknown>) => {
    await act(async () => void (await fn()));
    await calm();
  };
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(at(11));
    mockPermission = true;
    mockScheduled.clear();
  });
  afterEach(async () => {
    await act(async () => screen.unmount());
    jest.useRealTimers();
  });

  it('comes with a saved Go, for its lunch, and goes with the answer', async () => {
    await open();
    expect(mockScheduled.size).toBe(0);
    await run(() => ctx.append(go()));
    expect([...mockScheduled.keys()]).toEqual(['nosh-ate-2026-12-14']);
    expect(mockScheduled.get('nosh-ate-2026-12-14')).toMatchObject({ content: { data: { ask: WK } }, trigger: { date: at(13, 15) } });
    await run(() => ctx.confirmMeal({ windowKey: WK, outcome: 'ate_pick', dishId: 10, dishName: 'x', restaurant: 'x', pickDishId: 10, pickWasFirst: true }));
    expect(mockScheduled.size).toBe(0);
  });

  it('is there from the slide on, for a user who leaves before the undo runs out, and goes with Undo', async () => {
    const way = { windowKey: WK, dishName: 'Lamb tikka masala', minute: 735 };
    await open();
    await run(async () => ctx.setOnWay(way));
    expect(mockScheduled.get('nosh-ate-2026-12-14')).toMatchObject({ content: { data: { ask: WK } }, trigger: { date: at(13, 15) } });
    await run(async () => ctx.setOnWay(null)); // Undo
    expect(mockScheduled.size).toBe(0);
    await run(async () => ctx.setOnWay(way));
    await run(() => ctx.append(go()));
    await run(async () => ctx.setOnWay(null)); // saved
    expect([...mockScheduled.keys()]).toEqual(['nosh-ate-2026-12-14']);
  });

  it('has its own switch, on also for settings saved before it existed', async () => {
    expect(parseSettings('{"onboarded":true}').askAfter).toBe(true);
    await open();
    await run(() => ctx.append(go()));
    await run(() => ctx.updateSettings({ askAfter: false }));
    expect(mockScheduled.size).toBe(0);
    expect(ctx.settings.reminder.enabled).toBe(false); // and it needs no lunch nudge
    await run(() => ctx.updateSettings({ askAfter: true }));
    expect(mockScheduled.size).toBe(1);
  });

  it('waits for permission, without asking for it', async () => {
    mockPermission = false;
    await open();
    await run(() => ctx.append(go()));
    expect(mockScheduled.size).toBe(0);
    mockPermission = true;
    await run(async () => mockGranted?.());
    expect(mockScheduled.size).toBe(1);
  });

  it('is gone after Erase', async () => {
    await open();
    await run(() => ctx.append(go()));
    await run(() => ctx.eraseAll());
    expect(mockScheduled.size).toBe(0);
    bumpReminderEpoch();
  });
});

describe('holidays', () => {
  it('are found in any year', () => {
    const of = (year: number) => {
      const out: string[] = [];
      for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
        const date = d.toISOString().slice(0, 10);
        if (holidayOn(date)) out.push(`${date.slice(5)} ${holidayOn(date)}`);
      }
      return out;
    };
    const fixed = (memorial: string, labor: string, thanks: string) => [
      '01-01 New Year’s Day', `${memorial} Memorial Day`, '07-04 Independence Day', `${labor} Labor Day`, `${thanks} Thanksgiving`,
      '12-24 Christmas Eve', '12-25 Christmas Day', '12-31 New Year’s Eve',
    ];
    expect(of(2026)).toEqual(fixed('05-25', '09-07', '11-26'));
    expect(of(2027)).toEqual(fixed('05-31', '09-06', '11-25'));
    expect(of(2028)).toEqual(fixed('05-29', '09-04', '11-23'));
    expect(of(2029)).toEqual(fixed('05-28', '09-03', '11-22'));
    expect(of(2030)).toEqual(fixed('05-27', '09-02', '11-28'));
  });
});
