/**
 * Today with the server's picks: the same `Today` the screens draw, and a few things
 * only a server needs (`ServerToday`).
 *
 * The server keeps the lunch, so nothing shows as saved before it says so.  Go and
 * Not today are final there: both wait out the undo on the phone before they are
 * sent, and an answer whose undo never ran out was never given (D037).
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { areaById, type Area, type Point } from '../personal/area/areas';
import { DECK_SIZE, hasResponse, shouldReveal, UNDO_SECONDS, undoSecondsLeft } from '../personal/deck';
import {
  eventIds, pendingConfirmations, sessionFor, tasteInputs, type DeliveryApp, type HandoffMode, type KeyValueStorage, type NoshEvent,
  type PickSnapshot,
} from '../personal/events';
import { DEFAULT_LUNCH_MINUTE, localDate, LUNCH_WINDOW_END, type LunchWindow } from '../personal/mealWindow';
import type { Candidate } from '../personal/rank';
import type { PilotData } from '../personal/types';
import type { Today, TodayView } from '../personal/useToday';
import { saveProblem, sortError, type ServerApi, type ServerErrorKind } from './api';
import { editGoes, loadDay, saveDay, type KeptGo, type ServerDay } from './cache';
import type { Answers } from './answers';
import { chooseOption } from './choose';
import { answerDay, blockedText, canSwap, findOptions, isFinal, mergeDay, openDay } from './day';
import { historyEvents, keys, QUERY, useDishes, useMeals } from './queries';
import { clockMinute, goEvent, limitText, toCandidate, toSnapshot, type ServerCandidate } from './toCandidate';
import type { DishSummary, ServerMeal, ServerProposal } from './types';

/** After this long without an answer the screen says that the server is waking up. */
export const SLOW_MS = 4000;
export const REPLACED_NOTE = 'That pick is gone. Here’s another.';

export interface ServerProblem {
  kind: ServerErrorKind;
  title: string;
  body: string;
}

export interface ServerToday extends Today {
  /** Set while the server cannot be used.  `view` still shows this lunch's last pick, if the phone has one. */
  problem: ServerProblem | null;
  retry: () => void;
  /** The first answer is taking long: the server is waking up. */
  slow: boolean;
  /** A short line about a pick that was taken back, until `seeNote` or the next answer. */
  note: string | null;
  seeNote: () => void;
  /** Go or Not today waiting out its undo; null once it is sent for good. */
  undo: { action: 'go' | 'not_today'; left: number; saving: boolean } | null;
  /** Why the view is `closed`, and a price limit that would give a dish, for this lunch only. */
  nothingFits: { words: string; /** Nothing the user could change helps. */ holiday: boolean; raise: { label: string; cents: number } | null } | null;
  raisePrice: () => Promise<boolean>;
  /** The pick is on screen.  On the day of its lunch, it then stays (D070). */
  seen: () => void;
  /** Remembers the way out chosen after Go, on this phone only. */
  handoff: (mode: HandoffMode, app?: DeliveryApp) => void;
  /** The server's lunches as the events the phone would have: for the journal, the map, the payoff and the reminders. */
  events: NoshEvent[];
  /** Loved dishes, which the phone calls seeds. */
  seeds: number[];
  /** The Go of this lunch, and of today's after 3 PM, which can be answered also when the lunches could not be loaded. */
  accepted: readonly { windowKey: string; proposalId: string }[];
  /** Dishes the server mentioned, for `withDishes`. */
  dishes: DishSummary[];
  /** The lunches so far.  `missing`: they could not be loaded, so an empty journal means nothing. */
  history: 'ready' | 'loading' | 'missing';
}

export interface ServerTodayInput {
  api: ServerApi | null;
  userId: string | null;
  data: PilotData;
  area: Area;
  lunch: LunchWindow;
  /** A lunch on a later day is not asked about yet. */
  now: Date;
  /** Wait: the phone is still finding out where it is. */
  holding: boolean;
  /** The phone's position, exact enough for a walk; in memory only. */
  position: Point | null;
  /** The reminder of this lunch has come, so the pick it named stays. */
  reminded: boolean;
  reveal: { enabled: boolean; revealedWindow: string | null };
  onReveal: (windowKey: string) => void;
  storage: KeyValueStorage;
  /** After-lunch answers that the server does not have yet, and the meals it took since the app started (D078). */
  answers: Answers & { saved: readonly ServerMeal[] };
}

/** An answer waiting out its undo.  Nothing has been sent. */
interface Leaving {
  action: 'go' | 'not_today';
  windowKey: string;
  proposal: ServerProposal;
  candidate: ServerCandidate;
  index: number;
  minute: number;
  startedAt: number;
  committing: boolean;
}

export function describeProblem(kind: ServerErrorKind, hasPick: boolean): ServerProblem {
  const last = hasPick ? ' This is the last pick Nosh loaded.' : '';
  switch (kind) {
    case 'offline':
      return { kind, title: 'No connection', body: `Nosh could not reach its server. Check your connection and try again.${last}` };
    case 'signed_out':
      return { kind, title: 'You’re signed out', body: `Sign in again to get your picks.${last}` };
    case 'validation':
      return { kind, title: 'No pick for this lunch', body: 'Check your lunch days and your area in You.' };
    default:
      return { kind, title: 'Nosh is having trouble', body: `Your picks could not be loaded. Try again in a minute.${last}` };
  }
}

/** Null without an account. */
export function useServerToday(input: ServerTodayInput): ServerToday | null {
  const { api, userId, data, area, lunch, now, holding, reminded, reveal, onReveal, storage, answers } = input;
  const wk = lunch.key;
  // Where the phone is now says nothing about tomorrow's lunch.
  const position = lunch.isToday ? input.position : null;
  const client = useQueryClient();
  const dayKey = useMemo(() => keys.day(userId, wk), [userId, wk]);
  const on = api !== null && userId !== null;

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  /** The same, for a second tap that comes before the screen has drawn the first. */
  const leavingRef = useRef<Leaving | null>(null);
  useEffect(() => {
    leavingRef.current = leaving;
  }, [leaving]);
  const [clock, setClock] = useState(() => Date.now());
  const [revealedHere, setRevealedHere] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [passing, setPassing] = useState(false);
  const [goes, setGoes] = useState<readonly KeptGo[]>([]);
  const [owner, setOwner] = useState(userId);
  if (owner !== userId) {
    // Another account: an answer still waiting out its undo is not theirs.
    setOwner(userId);
    setLeaving(null);
    setRevealedHere(null);
    setGoes([]);
  }
  /** The lunch whose saved copy has been looked for. */
  const [loaded, setLoaded] = useState<string | null>(null);
  /** The account on screen.  An answer that comes back after it left must not fill the cache again. */
  const account = useRef<string | null>(null);

  useEffect(() => {
    account.current = userId;
    return () => {
      account.current = null;
    };
  }, [userId]);

  // --- What the server says.
  const { pending, meals } = useMeals(api, userId, client);
  const onboarding = useQuery({
    ...QUERY, queryKey: keys.onboarding(userId), enabled: on, queryFn: ({ signal }) => (api as ServerApi).getOnboarding(signal),
  });
  const schedule = useQuery({
    ...QUERY, queryKey: keys.schedule(userId), enabled: on, queryFn: ({ signal }) => (api as ServerApi).getSchedule(signal),
  });

  const mine = `${userId}/${wk}`;
  useEffect(() => {
    if (!on) return;
    let active = true;
    loadDay(storage, userId, wk).then((saved) => {
      if (!active) return;
      // Shown at once, and asked for again.
      if (saved && !client.getQueryData(dayKey)) client.setQueryData(dayKey, saved, { updatedAt: 1 });
      setLoaded(`${userId}/${wk}`);
    });
    return () => {
      active = false;
    };
  }, [on, storage, userId, wk, dayKey, client]);

  const query = useQuery({
    ...QUERY,
    queryKey: dayKey,
    enabled: on && loaded === mine && !holding,
    queryFn: ({ signal }) => {
      const before = client.getQueryData<ServerDay>(dayKey) ?? null;
      const swap = !reminded && canSwap(before, lunch.isToday);
      return openDay(api as ServerApi, { windowKey: wk, area: area.id, position, before, isToday: lunch.isToday, swap }, signal);
    },
  });
  const { refetch } = query;
  const day = query.data ?? null;

  useEffect(() => {
    if (!day || userId === null) return;
    saveDay(storage, userId, day).catch(() => console.warn('Nosh: could not keep this lunch for later.'));
  }, [day, storage, userId]);

  // --- The Go stays answerable until its own day ends, also after 3 PM without a connection (D078).
  const todayDate = localDate(now);
  const changeGoes = useCallback(
    (change?: (was: KeptGo[]) => KeptGo[]) => {
      if (userId === null) return;
      editGoes(storage, userId, todayDate, change).then(
        (list) => {
          if (account.current === userId) setGoes(list);
        },
        () => console.warn('Nosh: could not keep the Go for later.'),
      );
    },
    [storage, userId, todayDate],
  );
  const rememberGo = useCallback(
    (windowKey: string, proposalId: string, go: PickSnapshot) =>
      changeGoes((was) =>
        was.some((g) => g.proposalId === proposalId)
          ? was
          : [...was.filter((g) => g.windowKey !== windowKey), { windowKey, proposalId, at: new Date().toISOString(), go, answered: false }],
      ),
    [changeGoes],
  );
  useEffect(() => changeGoes(), [changeGoes]);

  const moving = day !== null && day.area !== area.id && !isFinal(day.session);
  const canOpen = on && loaded === mine && !holding;
  useEffect(() => {
    if (moving && canOpen) refetch();
  }, [moving, canOpen, area.id, refetch]);

  // A pick from the evening before can still change: it is not shown until the phone has looked for a closer one.
  const swapping = !reminded && canSwap(day, lunch.isToday) && (loaded !== mine || holding || (query.isFetching && position !== null));
  const wait = query.isFetching && (day === null || swapping);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [wait]);

  // Back in front: the pick may no longer be there, or the connection may be back.
  const wake = useRef<() => void>(() => undefined);
  useEffect(() => {
    wake.current = () => {
      if (!canOpen || leaving?.windowKey === wk || busyRef.current) return;
      if (query.isError || Date.now() - query.dataUpdatedAt > QUERY.staleTime) client.invalidateQueries({ queryKey: keys.all(userId) });
    };
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') wake.current();
    });
    return () => sub.remove();
  }, []);

  // --- When lunch is: the start of the schedule's window, or now if that is later.
  const plan = schedule.data?.meals.find((m) => m.meal_type === 'lunch');
  const start = clockMinute(plan?.local_window_start) ?? DEFAULT_LUNCH_MINUTE;
  const end = clockMinute(plan?.local_window_end) ?? LUNCH_WINDOW_END;
  const minute = lunch.isToday ? Math.min(Math.max(start, lunch.earliestMinute), end) : start;

  // --- History.
  const loved = onboarding.data?.loved_dishes;
  // Until the list is there: the meals that this phone has just had back from the server.
  const known = useMemo(
    () => meals.data ?? [...new Map([...answers.list.flatMap((k) => k.meal ?? []), ...answers.saved].map((m) => [m.id, m])).values()],
    [meals.data, answers.list, answers.saved],
  );
  const accepted = day?.session.state === 'accepted';
  // A Go whose reply was lost counts only once the server's lists show it: another phone may have gone for another dish.
  const sent = day?.sent ?? null;
  const arrived = sent !== null && (pending.data?.seen[sent.proposalId] !== undefined || known.some((m) => m.proposal_id === sent.proposalId));
  const goId = accepted ? (day.goId ?? (arrived ? sent.proposalId : null)) : null;
  const goCard = accepted ? (day.go ?? (arrived ? sent.go : null)) : null;
  useEffect(() => {
    if (goId !== null && goCard) rememberGo(wk, goId, goCard);
  }, [wk, goId, goCard, rememberGo]);
  useEffect(() => {
    const done = (g: KeptGo) => !g.answered && known.some((m) => m.proposal_id === g.proposalId);
    if (goes.some(done)) changeGoes((was) => was.map((g) => (done(g) ? { ...g, answered: true } : g)));
  }, [goes, known, changeGoes]);
  const waitingGoes = useMemo(
    () => goes.filter((g) => !g.answered && g.windowKey !== wk && g.windowKey.slice(0, 10) >= todayDate && pending.dataUpdatedAt <= Date.parse(g.at)),
    [goes, wk, todayDate, pending.dataUpdatedAt],
  );
  const eaten = useMemo(() => [...known.flatMap((m) => m.dish ?? []), ...answers.list.flatMap((k) => k.dish ?? [])], [known, answers.list]);
  const current = day?.session.current_proposal ?? null;
  const card = current?.dish ?? null;
  const shown = useMemo<DishSummary[]>(() => (card ? [{ ...card, us_familiarity: 3 }] : []), [card]);
  const waitingDishes = useMemo(() => Object.values(pending.data?.seen ?? {}).map((m) => m.dish), [pending.data]);
  // The card last: the others know how familiar the dish is.
  const dishes = useDishes(shown, waitingDishes, eaten, loved);
  const seeds = useMemo(() => loved?.map((d) => d.id) ?? [], [loved]);

  const events = useMemo<NoshEvent[]>(() => {
    const told = historyEvents(known, pending.data, loved ?? [], data, start, answers);
    const history = [
      ...told,
      ...waitingGoes.filter((g) => !told.some((e) => e.windowKey === g.windowKey)).map((g) => goEvent(g.windowKey, g.at, g.go)),
    ];
    if (!day) return history;
    const base = { at: `${lunch.date}T12:00:00.000Z`, windowKey: wk, type: 'response' as const };
    const now: NoshEvent[] = day.passed.map((dishId, i) => ({ ...base, id: eventIds.another(wk, i, dishId, ''), action: 'another', dishId, restaurant: '' }));
    // The card of this phone before what the server still tells.
    if (goCard) now.push(goEvent(wk, base.at, goCard));
    if (day.session.state === 'skipped') now.push({ ...base, id: eventIds.toggle(wk, 'not_today', 0), action: 'not_today', dishId: null, restaurant: null });
    return [...now, ...day.handoffs, ...history];
  }, [known, answers, pending.data, loved, data, start, day, goCard, lunch.date, wk, waitingGoes]);

  const session = useMemo(() => sessionFor(events, wk), [events, wk]);
  const asked = useMemo(() => pendingConfirmations(events, wk, now)[0] ?? null, [events, wk, now]);
  const taste = useMemo(() => tasteInputs(seeds, events), [seeds, events]);

  const pick = useMemo(
    () =>
      current &&
      toCandidate(current, {
        data,
        area: day?.pickArea ?? day?.session.area ?? area.id,
        day: lunch.day,
        minute,
        point: day?.options.find((o) => o.place_id === current.place_id)?.place_point,
        position,
      }),
    [current, data, day, area.id, lunch.day, minute, position],
  );

  // --- Saving.
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      Alert.alert(...saveProblem(e));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  /** Changes what the phone knows, unless the account has left meanwhile. */
  const write = (change: (was: ServerDay) => ServerDay) => {
    if (account.current === userId) client.setQueryData<ServerDay>(dayKey, (was) => was && change(was));
  };

  /** True once the server has saved it; false when it had moved on, and what is there now is on screen. */
  const answer = async (p: ServerProposal, action: 'go' | 'another' | 'not_today', go: PickSnapshot | null): Promise<boolean> => {
    if (!api || !day) return false;
    // An older answer to "what is there" must not come in after this one.
    await client.cancelQueries({ queryKey: dayKey });
    try {
      const look = action === 'another' && day.session.picks_left !== 1;
      const options = look ? await findOptions(api, { windowKey: wk, area: day.area, position }, { after_another: true }) : [];
      const next = chooseOption(options, day.area, position);
      const result = await api.respond(p.id, action, next?.option.offering_id);
      write((was) => answerDay(was, p, action, result, { go, options }));
      // Here too: the lunch on screen may have changed to tomorrow's during the request.
      if (go && account.current === userId) rememberGo(wk, p.id, go);
      if (action === 'go') client.invalidateQueries({ queryKey: keys.pending(userId) });
      // Only the session says what got in the way.
      if (result.session_state === 'exhausted' && day.session.picks_left !== 1 && account.current === userId) refetch();
      return true;
    } catch (e) {
      const { kind } = sortError(e);
      if (account.current !== userId) return false;
      if (kind === 'stale') {
        const again = await refetch();
        if (again.error) throw again.error;
        if (again.data?.session.current_proposal?.id !== p.id) return false;
      } else if (kind === 'offline') {
        if (go) write((was) => ({ ...was, sent: { proposalId: p.id, go } }));
      } else {
        refetch(); // shows on Today what is wrong, such as a sign-in that has ended
      }
      throw e;
    }
  };

  // The undo has run out.  Not through `run`, whose busy guard could drop the answer silently.
  const commit = async (l: Leaving) => {
    setLeaving((cur) => (cur?.startedAt === l.startedAt ? { ...cur, committing: true } : cur));
    const city = areaById(l.candidate.restaurant.area ?? area.id)?.city;
    try {
      await answer(l.proposal, l.action, l.action === 'go' ? toSnapshot(l.candidate, l.minute, city) : null);
    } catch (e) {
      Alert.alert(...saveProblem(e));
    } finally {
      setLeaving((cur) => (cur?.startedAt === l.startedAt ? null : cur));
    }
  };
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });

  // If the screen closes, or the lunch or the account changes, before the undo runs out, nothing is sent.
  useEffect(() => {
    if (!leaving || leaving.committing || leaving.windowKey !== wk || userId === null) return;
    const tick = setInterval(() => setClock(Date.now()), 250);
    const end = setTimeout(() => {
      commitRef.current(leaving);
    }, Math.max(0, leaving.startedAt + UNDO_SECONDS * 1000 - Date.now()));
    return () => {
      clearInterval(tick);
      clearTimeout(end);
    };
  }, [leaving, wk, userId]);

  // Go was given on another device, or its answer got lost: the lunches tell which dish.
  const unknownGo = accepted && session.state !== 'go';
  const { refetch: refetchPending } = pending;
  const { refetch: refetchMeals } = meals;
  useEffect(() => {
    if (!unknownGo) return;
    refetchPending();
    refetchMeals();
  }, [unknownGo, refetchPending, refetchMeals]);

  if (!on) return null;

  // --- What Today shows.
  const waiting = leaving !== null && leaving.windowKey === wk ? leaving : null;
  const passed = day?.passed ?? [];
  const front: Candidate | null = waiting?.candidate ?? pick;
  const go = session.state === 'go' ? session.go : null;

  const deck = [...passed, ...(go ? [go.dishId] : front ? [front.dishId] : [])].slice(0, DECK_SIZE);
  const index = go ? Math.min(passed.length, DECK_SIZE - 1) : (waiting?.index ?? passed.length);
  if (go) deck[index] = go.dishId;

  let view: TodayView;
  if (accepted) {
    // On another device: the dish comes with the lunches that wait for an answer.
    view = go ? { kind: 'going', go } : { kind: 'waiting' };
  } else if (day?.session.state === 'skipped' || waiting?.action === 'not_today') {
    view = { kind: 'skipped', pick: waiting?.candidate ?? null };
  } else if (waiting) {
    view = { kind: 'leaving', pick: waiting.candidate, undoLeft: undoSecondsLeft(waiting.startedAt, clock), committing: waiting.committing };
  } else if (!day || swapping || (moving && query.isFetching)) {
    view = { kind: 'waiting' };
  } else if (day.session.state === 'exhausted' && day.session.picks_left === 0) {
    view = { kind: 'third' };
  } else if (!pick) {
    view = { kind: 'closed', at: minute, canTryLater: false, hasPasses: false };
  } else if (
    revealedHere !== wk &&
    shouldReveal({
      enabled: reveal.enabled, windowKey: wk, revealedWindow: reveal.revealedWindow, responded: hasResponse(events, wk), hasPick: true,
    })
  ) {
    view = { kind: 'facedown', pick };
  } else {
    view = { kind: 'pick', pick, next: null, last: day.session.picks_left === 1, more: day.session.picks_left !== 1 };
  }

  const failed = query.error ?? (accepted && !go ? (pending.error ?? meals.error) : null);
  const raise = day?.session.nothing_fits?.price_raise ?? null;
  const leave = (action: Leaving['action']): boolean => {
    if (view.kind !== 'pick' || !current || !pick || busyRef.current || leavingRef.current?.windowKey === wk) return false;
    const now = Date.now();
    setClock(now);
    const next: Leaving = { action, windowKey: wk, proposal: current, candidate: pick, index, minute, startedAt: now, committing: false };
    leavingRef.current = next;
    setLeaving(next);
    return true;
  };
  const undo = (action: Leaving['action']): boolean => {
    if (waiting?.action !== action || waiting.committing) return false;
    setLeaving(null);
    return true;
  };

  return {
    view,
    deck,
    index,
    session,
    pending: asked,
    taste,
    busy,
    minute: go?.minute ?? waiting?.minute ?? minute,
    canChangeTime: false, // the schedule has one lunch time for every day
    setMinute: () => undefined,
    run,
    pass: async () => {
      if (view.kind !== 'pick' || !current || leavingRef.current?.windowKey === wk) return false;
      let saved = false;
      await run(async () => {
        setPassing(true);
        saved = await answer(current, 'another', null);
      });
      setPassing(false);
      return saved;
    },
    go: () => {
      leave('go');
    },
    undoGo: () => {
      undo('go');
    },
    notToday: () => Promise.resolve(leave('not_today')),
    undoNotToday: () => Promise.resolve(undo('not_today')),
    seeAgain: () => Promise.resolve(false), // the server does not bring passed dishes back
    turnOver: () => {
      setRevealedHere(wk);
      onReveal(wk);
    },
    problem: failed && !query.isFetching ? describeProblem(sortError(failed).kind, day !== null) : null,
    retry: () => {
      client.invalidateQueries({ queryKey: keys.all(userId) });
    },
    slow,
    note: day?.replaced && view.kind === 'pick' ? REPLACED_NOTE : null,
    seeNote: () => write((was) => ({ ...was, replaced: false })),
    undo: waiting && { action: waiting.action, left: undoSecondsLeft(waiting.startedAt, clock), saving: waiting.committing },
    nothingFits:
      view.kind === 'closed'
        ? {
            words: blockedText(day?.session.nothing_fits?.blocked_by ?? []),
            holiday: day?.session.nothing_fits?.blocked_by.includes('holiday') ?? false,
            raise: raise && { label: `Look up to ${limitText(raise.price_limit_cents)}, just ${lunch.isToday ? 'today' : 'tomorrow'}`, cents: raise.price_limit_cents },
          }
        : null,
    raisePrice: () =>
      !raise || !day
        ? Promise.resolve(false)
        : run(async () => {
            await client.cancelQueries({ queryKey: dayKey });
            try {
              const cents = raise.price_limit_cents;
              const options = await findOptions(api, { windowKey: wk, area: day.area, position }, { price_limit_cents: cents });
              const choice = chooseOption(options, day.area, position);
              const next = await api.raisePrice(day.session.id, cents, choice?.option.offering_id);
              // The user asked for this one: it stands in for nothing.
              write((was) => ({ ...mergeDay(was, next, was.area, options), replaced: false }));
            } catch (e) {
              if (sortError(e).kind !== 'offline') refetch();
              throw e;
            }
          }),
    seen: () => {
      const id = day?.session.current_proposal?.id;
      if (id && lunch.isToday && day.seen !== id) write((was) => ({ ...was, seen: id }));
    },
    handoff: (mode, app) => {
      const id = eventIds.handoff(wk, mode, app);
      write((was) => ({
        ...was,
        handoffs: [
          ...was.handoffs.filter((h) => h.id !== id),
          { id, at: new Date().toISOString(), windowKey: wk, type: 'handoff', mode, ...(app && { app }) },
        ],
      }));
    },
    passing,
    events,
    seeds,
    accepted: [...(goId === null ? [] : [{ windowKey: wk, proposalId: goId }]), ...waitingGoes],
    dishes,
    history: meals.data ? 'ready' : meals.isError && !meals.isFetching ? 'missing' : 'loading',
  };
}
