/**
 * The last lunch from the server, kept on the phone so that it can be read without a
 * connection.  One account's, and only until its lunch is over.  It holds no
 * position, no distance and no token.
 */

import type { HandoffEvent, KeyValueStorage, PickSnapshot } from '../personal/events';
import type { PickOption, ServerSession } from './types';

export const TODAY_KEY = 'nosh.server.today.v1';

export interface ServerDay {
  windowKey: string;
  /** The area it was asked for. */
  area: string;
  session: ServerSession;
  /** The choices it was opened with.  In memory only. */
  options: PickOption[];
  /** The area of the pick's restaurant, when the phone chose it. */
  pickArea: string | null;
  /** Dishes passed on this phone, oldest first. */
  passed: number[];
  /** What the card showed at Go. */
  go: PickSnapshot | null;
  /** A Go that may have arrived: no answer came back. */
  sent: { proposalId: string; go: PickSnapshot } | null;
  /** Ways out chosen after Go.  The server does not keep them. */
  handoffs: HandoffEvent[];
  /** The system took back the pick that was on screen. */
  replaced: boolean;
}

// One write after another, and none that began before the last sign-out.
let queue: Promise<unknown> = Promise.resolve();
let epoch = 0;

function next<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

export function saveDay(storage: KeyValueStorage, userId: string, day: ServerDay): Promise<void> {
  const mine = epoch;
  return next(async () => {
    if (mine === epoch) await storage.setItem(TODAY_KEY, JSON.stringify({ userId, day: { ...day, options: [] } }));
  });
}

/** Null when there is none, or it is another account's or another lunch's. */
export function loadDay(storage: KeyValueStorage, userId: string, windowKey: string): Promise<ServerDay | null> {
  return next(async () => {
    try {
      const v = JSON.parse((await storage.getItem(TODAY_KEY)) ?? 'null') as { userId?: string; day?: ServerDay } | null;
      const day = v?.day;
      return v?.userId === userId && day?.windowKey === windowKey && day.session && Array.isArray(day.passed) ? day : null;
    } catch {
      return null;
    }
  });
}

/** On sign-out and account switch.  The query cache is cleared by AuthProvider. */
export function clearServerCache(storage: KeyValueStorage): Promise<void> {
  epoch += 1;
  return next(() => storage.removeItem(TODAY_KEY));
}
