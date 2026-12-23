/**
 * Pure helpers for the Today screen's deck of three picks, the face-down
 * daily reveal, and the five-second undo before Go is recorded.
 *
 * Nothing here reads the clock or storage; callers pass everything in.
 */

import type { MealSession, NoshEvent } from './events';
import { candidateKey } from './rank';

/** Picks offered per lunch before the end card. */
export const DECK_SIZE = 3;

/** Seconds between tearing the Go stub and recording Go (D037: Go is final once recorded). */
export const UNDO_SECONDS = 5;

/**
 * Passes ("Another") in this window since the last "show them again"
 * (reset_passes).  The session's skip list is exactly that: each valid
 * Another adds one entry, a reset clears it, and nothing changes after Go.
 */
export function passesSinceReset(session: Pick<MealSession, 'skip'>): number {
  return session.skip.length;
}

export interface DeckPosition {
  /** 1-based number of the pick on top, capped at DECK_SIZE. */
  pickNumber: number;
  /** True once all three picks were passed: show the end card. */
  done: boolean;
  /** Cream cards to draw behind the top ticket (picks still to come, at most two). */
  behind: number;
}

/**
 * Where the user is in today's three.  `remaining` is how many dishes the
 * ranking still has (including the one on top), so the stack never promises
 * more cards than exist.
 */
export function deckPosition(passes: number, remaining: number): DeckPosition {
  const done = passes >= DECK_SIZE;
  const pickNumber = Math.min(passes + 1, DECK_SIZE);
  const left = done ? 0 : DECK_SIZE - pickNumber; // picks after this one
  const behind = Math.max(0, Math.min(left, remaining - 1, 2));
  return { pickNumber, done, behind };
}

/** True when the window already has any response (Go, Another, Not today, …). */
export function hasResponse(events: readonly NoshEvent[], windowKey: string): boolean {
  return events.some((e) => e.type === 'response' && e.windowKey === windowKey);
}

export interface RevealInput {
  /** The "Turn over the pick at lunch" setting. */
  enabled: boolean;
  windowKey: string;
  /** Window the user last turned over (persisted), or null. */
  revealedWindow: string | null;
  /** Whether the window already has a response. */
  responded: boolean;
  /** Whether there is a pick to show at all. */
  hasPick: boolean;
}

/** Show the face-down card only for an untouched window with a pick, not yet turned over. */
export function shouldReveal(i: RevealInput): boolean {
  return i.enabled && i.hasPick && !i.responded && i.revealedWindow !== i.windowKey;
}

/** Whole seconds left in the undo countdown (5, 4, … 0). */
export function undoSecondsLeft(startedAtMs: number, nowMs: number, total: number = UNDO_SECONDS): number {
  const left = total * 1000 - (nowMs - startedAtMs);
  return Math.max(0, Math.min(total, Math.ceil(left / 1000)));
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "WED 16 DEC" for a local "YYYY-MM-DD". */
export function revealDateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d, 12).getDay();
  return `${WEEKDAYS[day]} ${d} ${MONTHS[m - 1]}`;
}

/**
 * Put the pick a reminder named first, so Today opens on the dish the
 * notification promised.  Only when that candidate is still ranked (open at
 * the chosen time and not passed); otherwise the ranking is unchanged.
 */
export function announcedFirst<T extends { dishId: number; restaurant: { name: string } }>(
  candidates: readonly T[],
  announced: string | null | undefined,
): T[] {
  if (!announced) return [...candidates];
  const i = candidates.findIndex((c) => candidateKey(c.dishId, c.restaurant.name) === announced);
  if (i <= 0) return [...candidates];
  return [candidates[i], ...candidates.slice(0, i), ...candidates.slice(i + 1)];
}
