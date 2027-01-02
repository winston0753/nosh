/**
 * What the phone keeps of the server.  The last lunch, so that it can be read without a
 * connection: one account's, and only until its lunch is over.  And the areas that
 * have dishes, which are the same for everybody.  The last Go of a day, until that day
 * ends, so that it can be answered (D078).  Answers still to be sent are in
 * `answers.ts`.  No position, no distance, no token.
 */

import type { HandoffEvent, KeyValueStorage, PickSnapshot } from '../personal/events';
import { areaById, type Area } from '../personal/area/areas';
import { MAP_KEY } from '../personal/map/mapDay';
import type { PickOption, ServerSession } from './types';

export const TODAY_KEY = 'nosh.server.today.v1';
export const GOES_KEY = 'nosh.server.goes.v1';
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

/** A Go given on this phone.  The saved lunch gives way to tomorrow's at 3 PM; this stays until its own day ends, and is removed the next time the list is read. */
export interface KeptGo {
  windowKey: string;
  proposalId: string;
  /** When it was written down: lists that the server sent later know better. */
  at: string;
  /** What the card showed. */
  go: PickSnapshot;
  /** The server has the answer, so there is nothing to ask. */
  answered: boolean;
}

const isGo = (v: unknown): v is KeptGo => {
  const g = v as Partial<KeptGo> | null;
  return (
    [g?.windowKey, g?.proposalId, g?.at, g?.go?.dishName, g?.go?.restaurant].every((x) => typeof x === 'string') &&
    [g?.go?.dishId, g?.go?.minute].every((x) => typeof x === 'number')
  );
};

/** Changes the account's list and gives it back.  Lunches before `today` (a local date) are left out. */
export function editGoes(storage: KeyValueStorage, userId: string, today: string, change: (was: KeptGo[]) => KeptGo[] = (was) => was): Promise<KeptGo[]> {
  const mine = epoch;
  return next(async () => {
    let was: KeptGo[] = [];
    try {
      const v = JSON.parse((await storage.getItem(GOES_KEY)) ?? 'null') as { userId?: string; goes?: unknown } | null;
      if (v?.userId === userId && Array.isArray(v.goes)) was = v.goes.filter(isGo);
    } catch {
      // Not readable: as if there were none.
    }
    if (mine !== epoch) return [];
    const now = change(was);
    const goes = now.filter((g) => g.windowKey.slice(0, 10) >= today);
    if (now !== was || goes.length !== was.length) await storage.setItem(GOES_KEY, JSON.stringify({ userId, goes }));
    return goes;
  });
}

/** On sign-out and account switch.  The map's dishes are the account's too.  The query cache is cleared by AuthProvider. */
export function clearServerCache(storage: KeyValueStorage): Promise<void> {
  epoch += 1;
  return next(async () => {
    await storage.removeItem(TODAY_KEY);
    await storage.removeItem(GOES_KEY);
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
