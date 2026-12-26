/**
 * Everything Today knows and does, without how it looks: the pick in front, the
 * ones after it, Go with its undo, passes, Not today, and the face-down pick.
 *
 * The rules are the ones the lunch ticket had (D037, D050, D052, D055, D062); the
 * ranking, history and event store are used as they are.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { areaById, dataIn, FIRST_AREA, picksIn } from './area/areas';
import { stillAsked } from './checkIn';
import { DECK_SIZE, hasResponse, shouldReveal, UNDO_SECONDS, undoSecondsLeft } from './deck';
import { eventIds, pendingConfirmations, sessionFor, tasteInputs, type MealSession, type PickSnapshot } from './events';
import { isLimited, limitWords } from './limits';
import { lunchPicks } from './lunchPicks';
import { localDate, LUNCH_LAST_SLOT } from './mealWindow';
import { usePersonal } from './PersonalProvider';
import { candidateKey, topPick, type Candidate, type RankInput } from './rank';
import { pastPicks, recentDishes } from './recent';

type Toggle = 'not_today' | 'undo_not_today' | 'reset_passes';

/** A finished slide waiting out the undo; Go is not recorded yet. */
interface Leaving {
  windowKey: string;
  candidate: Candidate;
  /** Position in the three, kept so the picture stays put. */
  index: number;
  /** City of the restaurant's own area. */
  city: string;
  minute: number;
  startedAt: number;
  /** The undo ran out and Go is being saved: Undo is no longer offered. */
  committing: boolean;
}

export type TodayView =
  /** For a moment after opening: the phone is finding out where it is (D070). */
  | { kind: 'waiting'; words?: string }
  /** `more`: there is another after this one, but not yet known which (D074). */
  | { kind: 'pick'; pick: Candidate; next: Candidate | null; last: boolean; more?: boolean }
  | { kind: 'facedown'; pick: Candidate }
  | { kind: 'leaving'; pick: Candidate; undoLeft: number; committing: boolean }
  | { kind: 'going'; go: PickSnapshot }
  | { kind: 'skipped'; pick: Candidate | null }
  | { kind: 'third' }
  /** Plain words and what can be done about it; only the server source has it (D074). */
  | { kind: 'message'; title: string; body: string; actions: TodayAction[] }
  /** `limits`: the user's own, in words, when a dish would be left without them. */
  | { kind: 'closed'; limits?: string; at: number; canTryLater: boolean; hasPasses: boolean };

export interface TodayAction {
  label: string;
  onPress: () => void;
  testID: string;
}

/** One line under the tabs. */
export interface TodayNotice {
  text: string;
  /** For VoiceOver: what happened, and what a tap does. */
  why: string;
  hint: string;
  onPress: () => void;
}

export interface Today {
  view: TodayView;
  /** Dish IDs of today's picks in order: the passed ones, the one in front, the ones to come. */
  deck: number[];
  /** Which of the deck is in front; past its end when none is. */
  index: number;
  session: MealSession;
  pending: MealSession | null;
  taste: { liked: number[]; tried: number[] };
  busy: boolean;
  /** Lunch time, and the earliest one that can still be chosen. */
  minute: number;
  canChangeTime: boolean;
  setMinute: (minute: number) => void;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  /** Pass on the pick in front; true once it is saved. */
  pass: () => Promise<boolean>;
  go: () => void;
  undoGo: () => void;
  notToday: () => Promise<boolean>;
  undoNotToday: () => Promise<boolean>;
  seeAgain: () => Promise<boolean>;
  turnOver: () => void;
  /** Only the server source has these two (D074): a line about the pick on screen, and a pass that is still being saved. */
  notice?: TodayNotice | null;
  passing?: boolean;
}

/** Null while there is no data. */
export function useToday(): Today | null {
  const { nearby: data, everywhere, distances, holding, area, settings, events, now, lunch, announced, promised, shown, settled, append, updateSettings, setOnWay } = usePersonal();
  const wk = lunch.key;
  // The lunch time is set once per window, so the pick does not drift with the
  // clock before lunch.  Once that time has passed it follows the clock, so an
  // app left open since the morning never offers a place that has closed.
  const [chosen, setChosen] = useState({ key: wk, minute: lunch.defaultMinute });
  if (chosen.key !== wk) setChosen({ key: wk, minute: lunch.defaultMinute });
  const minute = Math.max(chosen.key === wk ? chosen.minute : lunch.defaultMinute, lunch.earliestMinute);
  const arrival = Math.max(minute, lunch.nowMinute);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [revealedHere, setRevealedHere] = useState<string | null>(null);

  const session = useMemo(() => {
    const s = sessionFor(events, wk);
    return data.ok ? { ...s, skip: picksIn(data.data, s.skip) } : s;
  }, [events, wk, data]);
  const taste = useMemo(() => tasteInputs(settings.seeds, events), [settings.seeds, events]);
  const recent = useMemo(() => recentDishes(wk, { shown, announced, events }), [wk, shown, announced, events]);
  const turn = useMemo(() => ({ date: lunch.date, ...pastPicks(wk, { shown, announced, events }) }), [wk, lunch.date, shown, announced, events]);
  const rank = useMemo<Omit<RankInput, 'skip' | 'penalties'>>(
    () => ({ day: lunch.day, minute: arrival, liked: taste.liked, tried: taste.tried, recent, distances, turn }),
    [lunch.day, arrival, taste, recent, distances, turn],
  );
  const picks = useMemo(
    () =>
      data.ok
        ? lunchPicks({
            data: data.data,
            windowKey: wk,
            rank,
            session,
            shown: { [wk]: [...settled] },
            announced: promised ? { [wk]: promised } : {},
          })
        : { passed: [], open: [] },
    [data, wk, rank, session, settled, promised],
  );
  const { limits } = settings;
  const tooLimited = useMemo(
    () =>
      picks.open.length === 0 && isLimited(limits) && everywhere.ok &&
      topPick(dataIn(everywhere.data, area.id), { ...rank, skip: session.skip, penalties: session.penalties }) !== undefined,
    [picks, limits, everywhere, area.id, rank, session],
  );
  const pending = useMemo(() => pendingConfirmations(events, wk, now).find((s) => stillAsked(s.windowKey, localDate(now))) ?? null, [events, wk, now]);

  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch {
      Alert.alert('Could not save', 'Nothing was lost. Please try again.');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // Go after the undo runs out.  It does not go through `run`: its busy guard
  // could drop the Go silently.  The event store saves one thing at a time, so
  // this is safe even if another save is still finishing.
  const recordGo = async (l: Leaving) => {
    setLeaving((cur) => (cur && cur.startedAt === l.startedAt ? { ...cur, committing: true } : cur));
    const c = l.candidate;
    try {
      await append({
        id: eventIds.go(l.windowKey),
        type: 'response',
        windowKey: l.windowKey,
        action: 'go',
        dishId: c.dishId,
        restaurant: c.restaurant.name,
        pick: {
          dishId: c.dishId,
          dishName: c.dish.name,
          restaurant: c.restaurant.name,
          address: c.restaurant.address,
          city: l.city,
          website: c.restaurant.website,
          price: c.offer.price,
          why: c.why,
          isNew: c.isNew,
          minute: l.minute,
        },
      });
    } catch {
      Alert.alert('Could not save', 'Lunch was not set. Please slide to go again.');
    } finally {
      setLeaving(null);
    }
  };
  const recordGoRef = useRef(recordGo);
  useEffect(() => {
    recordGoRef.current = recordGo;
  });

  // The undo countdown.  Go is appended only when it runs out.  If the screen
  // closes (or the lunch changes) first, the timers are cleared and nothing is
  // recorded: an unconfirmed slide is not a Go.  One whose time ran out while iOS had
  // stopped the app is recorded on return, also when its lunch is over by then.
  useEffect(() => {
    if (!leaving || leaving.committing) return;
    const left = leaving.startedAt + UNDO_SECONDS * 1000 - Date.now();
    if (leaving.windowKey !== wk && left > 0) {
      const drop = setTimeout(() => setLeaving(null), 0);
      return () => clearTimeout(drop);
    }
    const tick = setInterval(() => setClock(Date.now()), 250);
    const commit = setTimeout(
      () => {
        recordGoRef.current(leaving);
      },
      Math.max(0, left),
    );
    return () => {
      clearInterval(tick);
      clearTimeout(commit);
    };
  }, [leaving, wk]);

  // The question after lunch is scheduled from the slide on: the user may leave before the undo runs out.
  const wayKey = leaving?.windowKey ?? null;
  const wayDish = leaving?.candidate.dish.name ?? '';
  const wayMinute = leaving?.minute ?? 0;
  useEffect(() => {
    if (wayKey === null) return;
    setOnWay({ windowKey: wayKey, dishName: wayDish, minute: wayMinute });
    return () => setOnWay(null);
  }, [wayKey, wayDish, wayMinute, setOnWay]);

  if (!data.ok) return null;

  const { passed, open } = picks;
  const top = open[0];
  const waiting = leaving !== null && leaving.windowKey === wk ? leaving : null;
  const go = session.state === 'go' ? session.go : null;

  const deck = holding ? [] : [...passed, ...open.map((c) => c.dishId)].slice(0, DECK_SIZE);
  let index = passed.length;
  if (go) {
    deck[Math.min(index, DECK_SIZE - 1)] = go.dishId;
    index = Math.min(index, DECK_SIZE - 1);
  } else if (waiting) {
    deck[waiting.index] = waiting.candidate.dishId;
    index = waiting.index;
  }

  let view: TodayView;
  if (go) {
    view = { kind: 'going', go };
  } else if (session.state === 'skipped') {
    view = { kind: 'skipped', pick: top ?? null };
  } else if (waiting) {
    view = {
      kind: 'leaving',
      pick: waiting.candidate,
      undoLeft: undoSecondsLeft(waiting.startedAt, clock),
      committing: waiting.committing,
    };
  } else if (holding) {
    view = { kind: 'waiting' };
  } else if (passed.length >= DECK_SIZE) {
    view = { kind: 'third' };
  } else if (!top) {
    view = { kind: 'closed', ...(tooLimited && { limits: limitWords(limits) }), at: arrival, canTryLater: minute < LUNCH_LAST_SLOT, hasPasses: session.skip.length > 0 };
  } else if (
    revealedHere !== wk &&
    shouldReveal({
      enabled: settings.revealPick,
      windowKey: wk,
      revealedWindow: settings.revealedWindow,
      responded: hasResponse(events, wk),
      hasPick: true,
    })
  ) {
    view = { kind: 'facedown', pick: top };
  } else {
    view = { kind: 'pick', pick: top, next: open[1] ?? null, last: passed.length === DECK_SIZE - 1 };
  }

  const toggle = (action: Toggle) =>
    run(() =>
      append({
        id: eventIds.toggle(wk, action, session.toggleSeq),
        type: 'response',
        windowKey: wk,
        action,
        dishId: null,
        restaurant: null,
      }),
    );

  return {
    view,
    deck,
    index,
    session,
    pending,
    taste,
    busy,
    minute: go?.minute ?? waiting?.minute ?? minute,
    canChangeTime: !go && !waiting,
    setMinute: (m) => setChosen({ key: wk, minute: m }),
    run,
    pass: () =>
      view.kind !== 'pick'
        ? Promise.resolve(false)
        : run(() =>
            append({
              id: eventIds.another(wk, session.toggleSeq, view.pick.dishId, view.pick.restaurant.name),
              type: 'response',
              windowKey: wk,
              action: 'another',
              dishId: view.pick.dishId,
              restaurant: view.pick.restaurant.name,
            }),
          ),
    go: () => {
      if (view.kind !== 'pick' || busyRef.current) return;
      const now = Date.now();
      setClock(now);
      const city = areaById(view.pick.restaurant.area ?? FIRST_AREA)?.city ?? area.city;
      setLeaving({ windowKey: wk, candidate: view.pick, index, city, minute, startedAt: now, committing: false });
    },
    undoGo: () => setLeaving((cur) => (cur?.committing ? cur : null)),
    notToday: () => toggle('not_today'),
    undoNotToday: () => toggle('undo_not_today'),
    seeAgain: () => toggle('reset_passes'),
    turnOver: () => {
      setRevealedHere(wk);
      updateSettings({ revealedWindow: wk }).catch(() => undefined);
    },
  };
}

/** The key under which a pick counts as shown for this lunch. */
export const shownKey = (c: Candidate) => candidateKey(c.dishId, c.restaurant.name);
