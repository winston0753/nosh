/**
 * The after-lunch questions with the server's answers: the same `AfterLunch` the
 * sheets draw.  The step comes from what the server has saved, so a double tap, a
 * retry or a second phone never records twice: the first answer stays (D038).  An answer
 * is kept on the phone until the server has it (D078), and shows as the answer meanwhile.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { lunchStep } from '../personal/afterLunch/logic';
import { canAnswer, journal, sessionFor, type JournalEntry, type NoshEvent } from '../personal/events';
import { DOUBLE_TAP_MS, type AfterLunch } from '../personal/home/useAfterLunch';
import { checkDishName, ServerError, type ServerApi } from './api';
import { keys, QUERY, showMeal, useMeals } from './queries';
import type { DishSummary, MealAnswer, ServerMeal } from './types';
import type { KeptAnswers } from './useAnswers';
import type { ServerToday } from './useServerToday';

export interface ServerMeals extends AfterLunch {
  /** The server's journal, newest first. */
  journal: JournalEntry[];
  /** The restaurant's other dishes, for `withDishes`: `others` has only their numbers. */
  otherDishes: DishSummary[];
  /**
   * Gives the whole answer to a lunch again, as it should have been.  Correcting to
   * "didn't go" takes the meal back.  True once it is saved.
   */
  correct: (windowKey: string, answer: MealAnswer, enjoyed: boolean | null) => Promise<boolean>;
}

interface Input {
  api: ServerApi | null;
  userId: string | null;
  /** `ServerToday`'s: the server's lunches as events. */
  events: readonly NoshEvent[];
  /** `ServerToday`'s too. */
  accepted: ServerToday['accepted'];
  answers: KeptAnswers;
  now: Date;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  toToday: () => void;
  toMap: () => void;
}

const hex = (n: number) => Math.floor(Math.random() * 16 ** n).toString(16).padStart(n, '0');
/** A version 4 UUID.  It only has to differ from the other corrections of one meal. */
const newKey = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(6)}${hex(6)}`;

export function useServerMeals({ api, userId, events, accepted, answers, now, busy, run, toToday, toMap }: Input): ServerMeals {
  const client = useQueryClient();
  const { pending, meals } = useMeals(api, userId, client);
  const [windowKey, setWindowKey] = useState<string | null>(null);
  /** A lunch asked for, such as by a link, before the server's lunches were there. */
  const [wanted, setWanted] = useState<string | null>(null);
  // Kept when the questions close, for the same lunch.
  const [draft, setDraft] = useState({ key: '', choosing: false, typed: '' });
  /** The key of a correction that may not have arrived, for the next try of the same one. */
  const unsent = useRef<{ what: string; key: string } | null>(null);
  const [owner, setOwner] = useState(userId);
  if (owner !== userId) {
    // Another account: nothing asked or typed before is theirs.
    setOwner(userId);
    setWindowKey(null);
    setWanted(null);
    setDraft({ key: '', choosing: false, typed: '' });
  }
  /** The account on screen, for answers that come back after it left. */
  const account = useRef<string | null>(null);
  useEffect(() => {
    account.current = userId;
    return () => {
      account.current = null;
    };
  }, [userId]);

  const loaded = pending.data !== undefined && meals.data !== undefined;
  const hasGo = (key: string) => sessionFor(events, key).go !== null;
  if (wanted !== null && loaded) {
    setWanted(null);
    if (hasGo(wanted)) setWindowKey(wanted);
  }
  const session = useMemo(() => {
    const s = windowKey === null ? null : sessionFor(events, windowKey);
    return s?.go ? s : null;
  }, [events, windowKey]);
  const mine = draft.key === windowKey ? draft : { key: windowKey ?? '', choosing: false, typed: '' };
  const step = session && lunchStep(session, mine.choosing);
  const open = pending.data?.open.find((m) => m.meal_window_key === windowKey) ?? null;
  const proposalId = open?.proposal_id ?? accepted.find((g) => g.windowKey === windowKey)?.proposalId ?? null;

  const others = useQuery({
    ...QUERY,
    queryKey: keys.others(userId, proposalId),
    // Asked for with the first question, so that the list is there with the second.
    enabled: api !== null && userId !== null && proposalId !== null,
    queryFn: ({ signal }) => (api as ServerApi).listOtherDishes(proposalId as string, signal),
  });
  const otherDishes = useMemo(() => others.data ?? [], [others.data]);

  const appeared = useRef(0);
  useEffect(() => {
    appeared.current = Date.now();
  }, [windowKey, step]);
  /** Runs an answer, unless its question has only just appeared. */
  const answer = (fn: () => void) => {
    if (Math.abs(Date.now() - appeared.current) >= DOUBLE_TAP_MS) fn();
  };

  /** For a correction, which is not kept: shows what the server saved, and only that. */
  const save = async (send: () => Promise<ServerMeal>) => {
    const lists = [keys.pending(userId), keys.meals(userId)];
    // Lists asked for before this answer must not come in after it.
    await Promise.all(lists.map((queryKey) => client.cancelQueries({ queryKey })));
    let saved: ServerMeal;
    try {
      saved = await send();
    } catch (e) {
      if (account.current === userId) lists.forEach((queryKey) => client.invalidateQueries({ queryKey }));
      throw e;
    }
    if (userId !== null) await showMeal(client, userId, saved, () => account.current === userId);
  };

  /** Looks for it again, so that the next try can work. */
  const missing = () => {
    if (account.current === userId) [keys.pending(userId), keys.meals(userId)].forEach((queryKey) => client.invalidateQueries({ queryKey }));
    return new ServerError('server', 'no_meal', null, 'The lunch is not loaded');
  };
  /** Answers are final and the server takes one for any day, so the phone refuses an early one (D073). */
  const check = () => {
    if (windowKey === null || !canAnswer(windowKey, now)) throw new ServerError('validation', 'not_yet', null, 'This lunch has not come yet');
  };
  /** `dish`: what was eaten, where the phone knows it. */
  const confirm = (what: MealAnswer, dish: DishSummary | null = null) =>
    answer(() =>
      run(async () => {
        check();
        if ('dish_name' in what) checkDishName(what.dish_name);
        if (!session?.go || !proposalId) throw missing();
        await answers.keep({ windowKey: session.windowKey, proposalId, go: session.go, answer: what, dish });
      }),
    );

  return {
    session,
    step,
    busy,
    others: otherDishes.map((d) => d.id),
    otherDishes,
    typed: mine.typed,
    open: (key) => {
      if (!canAnswer(key, now)) return false;
      if (hasGo(key)) setWindowKey(key);
      else if (!loaded) setWanted(key);
      else return false;
      return true;
    },
    close: () => {
      setWindowKey(null);
      setWanted(null);
    },
    ate: () => confirm({ outcome: 'ate_pick' }, open?.dish),
    chooseOther: () => answer(() => setDraft({ ...mine, choosing: true })),
    backToAsk: () => setDraft({ ...mine, choosing: false }),
    type: (typed) => setDraft({ ...mine, typed }),
    // The server looks the words up in the whole catalog, so the phone does not.
    saveTyped: () => {
      const name = mine.typed.trim();
      if (name) confirm({ outcome: 'ate_other', dish_name: name });
    },
    ateOther: (id) => confirm({ outcome: 'ate_other', dish_id: id }, otherDishes.find((d) => d.id === id)),
    didntGo: () => confirm({ outcome: 'didnt_go' }),
    enjoy: (enjoyed) =>
      answer(() =>
        run(async () => {
          check();
          const go = session?.go;
          // Looked up when it is kept: the first answer may have arrived a moment ago.
          const known = () => {
            const meal = [...(client.getQueryData<ServerMeal[]>(keys.meals(userId)) ?? []), ...answers.saved].find((m) => m.meal_window_key === windowKey);
            return meal && go ? { meal, go } : null;
          };
          if (!go || !(await answers.keepEnjoyment(session.windowKey, enjoyed, known))) throw missing();
        }),
      ),
    partial: meals.data === undefined,
    toToday,
    toMap,
    journal: useMemo(() => journal(events), [events]),
    correct: (key, what, enjoyed) =>
      run(async () => {
        const meal = meals.data?.find((m) => m.meal_window_key === key);
        if (!api || !meal) throw missing();
        const same = JSON.stringify([meal.id, what, enjoyed]);
        if (unsent.current?.what !== same) unsent.current = { what: same, key: newKey() };
        const id = unsent.current.key;
        await save(() => api.correctMeal(meal.id, id, what, enjoyed));
        unsent.current = null;
      }),
  };
}
