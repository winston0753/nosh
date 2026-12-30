/** Today's deck of three, the daily reveal decision, the Go undo countdown and the reveal setting. */

import {
  announcedFirst,
  DECK_SIZE,
  deckPosition,
  hasResponse,
  passesSinceReset,
  revealDateLabel,
  shouldReveal,
  undoSecondsLeft,
} from '../deck';
import { eventIds, sessionFor, type NoshEvent } from '../events';
import { DEFAULT_SETTINGS, parseSettings } from '../settings';

const wk = '2026-12-16#lunch';
let n = 0;
const at = () => `2026-12-16T19:00:${String(n++).padStart(2, '0')}Z`;
const another = (seq: number, dishId: number, r = 'R'): NoshEvent => ({
  id: eventIds.another(wk, seq, dishId, r), at: at(), type: 'response', windowKey: wk, action: 'another', dishId, restaurant: r,
});
const toggle = (action: 'not_today' | 'undo_not_today' | 'reset_passes', seq: number): NoshEvent => ({
  id: eventIds.toggle(wk, action, seq), at: at(), type: 'response', windowKey: wk, action, dishId: null, restaurant: null,
});

describe('passes and the deck', () => {
  it('counts Anothers in this window since the last reset', () => {
    const events = [another(0, 1), another(0, 2), toggle('reset_passes', 0), another(1, 1)];
    expect(passesSinceReset(sessionFor(events, wk))).toBe(1);
    expect(passesSinceReset(sessionFor(events.slice(0, 2), wk))).toBe(2);
    expect(passesSinceReset(sessionFor(events, '2026-12-17#lunch'))).toBe(0);
  });

  it('Not today and its Undo do not reset the count', () => {
    const events = [another(0, 1), toggle('not_today', 0), toggle('undo_not_today', 1), another(2, 2)];
    expect(passesSinceReset(sessionFor(events, wk))).toBe(2);
  });

  it('numbers picks 1–3 and ends after the third pass', () => {
    expect(DECK_SIZE).toBe(3);
    expect(deckPosition(0, 10)).toEqual({ pickNumber: 1, done: false, behind: 2 });
    expect(deckPosition(1, 10)).toEqual({ pickNumber: 2, done: false, behind: 1 });
    expect(deckPosition(2, 10)).toEqual({ pickNumber: 3, done: false, behind: 0 });
    expect(deckPosition(3, 10)).toEqual({ pickNumber: 3, done: true, behind: 0 });
    expect(deckPosition(5, 10).done).toBe(true);
  });

  it('never stacks more cards than there are candidates', () => {
    expect(deckPosition(0, 1).behind).toBe(0);
    expect(deckPosition(0, 2).behind).toBe(1);
    expect(deckPosition(0, 0).behind).toBe(0);
  });
});

describe('daily reveal', () => {
  const base = { enabled: true, windowKey: wk, revealedWindow: null, responded: false, hasPick: true };
  it('shows face down only for an untouched window with a pick, until turned over', () => {
    expect(shouldReveal(base)).toBe(true);
    expect(shouldReveal({ ...base, enabled: false })).toBe(false);
    expect(shouldReveal({ ...base, revealedWindow: wk })).toBe(false);
    expect(shouldReveal({ ...base, revealedWindow: '2026-12-15#lunch' })).toBe(true);
    expect(shouldReveal({ ...base, responded: true })).toBe(false);
    expect(shouldReveal({ ...base, hasPick: false })).toBe(false);
  });

  it('any response in the window counts as answered', () => {
    expect(hasResponse([], wk)).toBe(false);
    expect(hasResponse([another(0, 1)], wk)).toBe(true);
    expect(hasResponse([another(0, 1)], '2026-12-17#lunch')).toBe(false);
  });

  it('labels the date like the card: WED 16 DEC', () => {
    expect(revealDateLabel('2026-12-16')).toBe('WED 16 DEC');
    expect(revealDateLabel('2027-01-04')).toBe('MON 4 JAN');
  });
});

describe('undo countdown', () => {
  it('counts whole seconds down from 5 to 0', () => {
    expect(undoSecondsLeft(1000, 1000)).toBe(5);
    expect(undoSecondsLeft(1000, 1001)).toBe(5);
    expect(undoSecondsLeft(1000, 2000)).toBe(4);
    expect(undoSecondsLeft(1000, 5999)).toBe(1);
    expect(undoSecondsLeft(1000, 6000)).toBe(0);
    expect(undoSecondsLeft(1000, 99999)).toBe(0);
    expect(undoSecondsLeft(1000, 0)).toBe(5); // clock skew never shows more than 5
  });
});

describe('announced pick first', () => {
  const c = (dishId: number, name: string) => ({ dishId, restaurant: { name } });
  const list = [c(1, 'A'), c(2, 'B'), c(3, 'C')];
  it('moves the named pick to the front, keeping the rest in order', () => {
    expect(announcedFirst(list, '3@C').map((x) => x.dishId)).toEqual([3, 1, 2]);
    expect(announcedFirst(list, '1@A').map((x) => x.dishId)).toEqual([1, 2, 3]);
  });
  it('leaves the ranking alone when the pick is gone (passed or closed) or none was named', () => {
    expect(announcedFirst(list, '9@Z').map((x) => x.dishId)).toEqual([1, 2, 3]);
    expect(announcedFirst(list, '3@A').map((x) => x.dishId)).toEqual([1, 2, 3]);
    expect(announcedFirst(list, undefined)).toEqual(list);
    expect(announcedFirst(list, null)).not.toBe(list);
  });
});

describe('settings', () => {
  it('turns the reveal on by default, including for settings saved before it existed', () => {
    expect(DEFAULT_SETTINGS.revealPick).toBe(true);
    expect(DEFAULT_SETTINGS.revealedWindow).toBeNull();
    const old = parseSettings(JSON.stringify({ onboarded: true, seeds: [1], reminder: { enabled: true, hour: 12, minute: 0 } }));
    expect(old).toEqual({
      onboarded: true,
      seeds: [1],
      reminder: { enabled: true, hour: 12, minute: 0 },
      revealPick: true,
      revealedWindow: null,
      askAfter: true,
      limits: { food: [], price: null },
      area: { id: 'san-mateo-downtown', follow: false },
    });
  });

  it('keeps a saved choice and the last turned-over window; ignores bad values', () => {
    expect(parseSettings(JSON.stringify({ revealPick: false, revealedWindow: wk }))).toMatchObject({
      revealPick: false,
      revealedWindow: wk,
    });
    expect(parseSettings(JSON.stringify({ revealPick: 'no', revealedWindow: 7 }))).toMatchObject({
      revealPick: true,
      revealedWindow: null,
    });
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});
