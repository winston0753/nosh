/**
 * What the phone keeps of the server.  The last lunch, so that it can be read without a
 * connection: one account's, and only until its lunch is over.  And the areas that
 * have dishes, which are the same for everybody.  Answers still to be sent are in
 * `answers.ts`.  No position, no distance, no token.
 */

import type { HandoffEvent, KeyValueStorage, PickSnapshot } from '../personal/events';
import { areaById, type Area } from '../personal/area/areas';
import { MAP_KEY } from '../personal/map/mapDay';
import type { PickOption, ServerSession } from './types';

export const TODAY_KEY = 'nosh.server.today.v1';
export const AREAS_KEY = 'nosh.server.areas.v1';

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
  /** The pick that Go was given to, for its answer when the lunches cannot be loaded.  Missing in lunches saved before D078. */
  goId?: string | null;
  /** A Go that may have arrived: no answer came back. */
  sent: { proposalId: string; go: PickSnapshot } | null;
  /** Ways out chosen after Go.  The server does not keep them. */
  handoffs: HandoffEvent[];
  /** The system took back the pick that was on screen. */
  replaced: boolean;
  /** The open pick was made before the day of its lunch. */
  ahead: boolean;
  /** The pick that was on screen on the day of its lunch: that one stays (D070). */
  seen: string | null;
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

/** On sign-out and account switch.  The map's dishes are the account's too.  The query cache is cleared by AuthProvider. */
export function clearServerCache(storage: KeyValueStorage): Promise<void> {
  epoch += 1;
  return next(async () => {
    await storage.removeItem(TODAY_KEY);
    await storage.removeItem(MAP_KEY);
  });
}

/** The areas the app knows, by the server's numbers. */
export const areasFrom = (ids: readonly string[]): Area[] => ids.flatMap((id) => areaById(id) ?? []);

export async function loadAreas(storage: KeyValueStorage): Promise<string[]> {
  try {
    const v: unknown = JSON.parse((await storage.getItem(AREAS_KEY)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const saveAreas = (storage: KeyValueStorage, ids: readonly string[]) => storage.setItem(AREAS_KEY, JSON.stringify(ids));
