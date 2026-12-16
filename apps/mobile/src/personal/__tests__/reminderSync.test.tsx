/**
 * Reminder rescheduling: picks are saved before notifications are scheduled,
 * a failed save schedules nothing, off clears the picks, Erase wins over a run
 * in flight, and all scheduling work runs one job at a time.
 */

import React, { useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { memoryStorage, type KeyValueStorage } from '../events';
import { PersonalProvider, usePersonal, type PersonalContextValue } from '../PersonalProvider';
import { ANNOUNCED_KEY } from '../reminder';
import { bumpReminderEpoch, enqueueReminderWork, reminderEpoch } from '../reminderQueue';
import { SETTINGS_KEY } from '../settings';
import { useReminderSync } from '../useReminderSync';

const mockLog: string[] = [];
const mockScheduled = new Map<string, unknown>();
let mockPermission = true;

jest.mock('../notifications', () => ({
  hasNotificationPermission: async () => mockPermission,
  onReminderPermissionGranted: () => () => undefined,
  notificationsApi: {
    getAllScheduledNotificationsAsync: async () => [...mockScheduled.keys()].map((identifier) => ({ identifier })),
    cancelScheduledNotificationAsync: async (id: string) => {
      mockScheduled.delete(id);
    },
    scheduleNotificationAsync: async (req: { identifier: string }) => {
      mockLog.push(`schedule:${req.identifier}`);
      mockScheduled.set(req.identifier, req);
      return req.identifier;
    },
  },
}));

const monday9 = () => new Date(2026, 11, 14, 9, 0);

let ctx: PersonalContextValue | null = null;
function Probe() {
  const value = usePersonal();
  useEffect(() => {
    ctx = value;
  });
  useReminderSync();
  return null;
}

function storageWith(reminderOn: boolean, extra: Record<string, string> = {}) {
  return memoryStorage({
    [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [], reminder: { enabled: reminderOn, hour: 11, minute: 45 } }),
    ...extra,
  });
}

async function mount(storage: KeyValueStorage): Promise<ReactTestRenderer> {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(
      <PersonalProvider data={{ ok: true, data: pilotFixture }} storage={storage} clock={monday9}>
        <Probe />
      </PersonalProvider>,
    );
  });
  return r as ReactTestRenderer;
}

async function settle() {
  await act(async () => {
    jest.advanceTimersByTime(1100);
  });
  for (let i = 0; i < 10; i += 1) await act(async () => undefined);
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(monday9());
  mockLog.length = 0;
  mockScheduled.clear();
  mockPermission = true;
  ctx = null;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('useReminderSync', () => {
  it('saves the announced picks before scheduling the notifications', async () => {
    const base = storageWith(true);
    const storage: KeyValueStorage = {
      ...base,
      setItem: async (k, v) => {
        if (k === ANNOUNCED_KEY) mockLog.push('save');
        await base.setItem(k, v);
      },
    };
    const r = await mount(storage);
    await settle();
    expect(mockLog[0]).toBe('save');
    expect(mockLog.filter((x) => x.startsWith('schedule:'))).toHaveLength(5);
    expect(JSON.parse(base.data[ANNOUNCED_KEY])['2026-12-14#lunch']).toBeDefined();
    await act(async () => r.unmount());
  });

  it('schedules nothing when the picks cannot be saved, and says so', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const base = storageWith(true);
    const storage: KeyValueStorage = {
      ...base,
      setItem: async (k, v) => {
        if (k === ANNOUNCED_KEY) throw new Error('disk full');
        await base.setItem(k, v);
      },
    };
    const r = await mount(storage);
    await settle();
    expect(mockScheduled.size).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    await act(async () => r.unmount());
  });

  it('clears stored picks when the reminder is off or permission is missing', async () => {
    const prev = JSON.stringify({ '2026-12-15#lunch': '10@Alpha Kitchen' });
    const off = storageWith(false, { [ANNOUNCED_KEY]: prev });
    const r1 = await mount(off);
    await settle();
    expect(JSON.parse(off.data[ANNOUNCED_KEY])).toEqual({});
    await act(async () => r1.unmount());

    mockPermission = false;
    const denied = storageWith(true, { [ANNOUNCED_KEY]: prev });
    const r2 = await mount(denied);
    await settle();
    expect(JSON.parse(denied.data[ANNOUNCED_KEY])).toEqual({});
    expect(mockScheduled.size).toBe(0);
    await act(async () => r2.unmount());
  });

  it('a run in flight when Erase happens writes no picks back', async () => {
    const base = storageWith(true);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const storage: KeyValueStorage = {
      ...base,
      setItem: async (k, v) => {
        if (k === ANNOUNCED_KEY) await gate; // the save is slow
        await base.setItem(k, v);
      },
    };
    const r = await mount(storage);
    await act(async () => {
      jest.advanceTimersByTime(1100);
    });
    for (let i = 0; i < 5; i += 1) await act(async () => undefined);
    await act(async () => {
      void ctx?.eraseAll();
      release();
    });
    for (let i = 0; i < 10; i += 1) await act(async () => undefined);
    expect(base.data[ANNOUNCED_KEY]).toBeUndefined();
    expect(ctx?.announced).toEqual({});
    expect(mockScheduled.size).toBe(0);
    await act(async () => r.unmount());
  });
});

describe('reminder queue', () => {
  it('runs jobs one at a time, in order, even after a failure', async () => {
    jest.useRealTimers();
    const order: string[] = [];
    let releaseA: () => void = () => undefined;
    const a = enqueueReminderWork(async () => {
      order.push('a:start');
      await new Promise<void>((res) => {
        releaseA = res;
      });
      order.push('a:end');
      throw new Error('a failed');
    });
    const b = enqueueReminderWork(async () => {
      order.push('b');
      return 2;
    });
    await Promise.resolve();
    releaseA();
    await expect(a).rejects.toThrow('a failed');
    await expect(b).resolves.toBe(2);
    expect(order).toEqual(['a:start', 'a:end', 'b']);
  });

  it('bumps the epoch on Erase', () => {
    const e = reminderEpoch();
    bumpReminderEpoch();
    expect(reminderEpoch()).toBe(e + 1);
  });
});
