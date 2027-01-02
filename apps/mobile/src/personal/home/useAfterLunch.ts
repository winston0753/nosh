/**
 * The after-lunch questions as a layer of the home screen, not a screen of their
 * own: closing them, or a tapped reminder, keeps a half-typed dish name.  What is
 * saved, and when, is as it was on the old confirm screen.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { confirmInput, enjoyDraft, lunchStep, otherDishes, typedDish, type LunchStep } from '../afterLunch/logic';
import { canAnswer, sessionFor, type MealOutcome, type MealSession } from '../events';
import { usePersonal } from '../PersonalProvider';
import type { PilotData } from '../types';

/**
 * The next question appears where the last button was, and answers are final.  For
 * this long a tap on it is taken for the second half of a double tap.
 */
export const DOUBLE_TAP_MS = 400;

export interface AfterLunch {
  /** Null while no lunch is being asked about. */
  session: MealSession | null;
  step: LunchStep | null;
  busy: boolean;
  /** The restaurant's other dishes. */
  others: number[];
  typed: string;
  /** The earlier lunches are not loaded, so nothing can be counted.  Never on the phone's own source. */
  partial?: boolean;
  /** False, and nothing opens, when there is no Go to ask about or its lunch is on a later day. */
  open: (windowKey: string) => boolean;
  close: () => void;
  ate: () => void;
  chooseOther: () => void;
  backToAsk: () => void;
  type: (text: string) => void;
  saveTyped: () => void;
  ateOther: (dishId: number) => void;
  didntGo: () => void;
  enjoy: (enjoyed: boolean | null) => void;
  toToday: () => void;
  toMap: () => void;
}

interface Input {
  data: PilotData;
  busy: boolean;
  /** Runs one save at a time, and says so when one fails. */
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  toToday: () => void;
  toMap: () => void;
}

export function useAfterLunch({ data, busy, run, toToday, toMap }: Input): AfterLunch {
  const { events, now, everywhere, append, confirmMeal } = usePersonal();
  const [windowKey, setWindowKey] = useState<string | null>(null);
  // Kept when the questions close, for the same lunch.
  const [draft, setDraft] = useState({ key: '', choosing: false, typed: '' });

  const askable = (key: string) => sessionFor(events, key).go !== null && canAnswer(key, now);
  const session = useMemo(() => {
    const s = windowKey === null ? null : sessionFor(events, windowKey);
    return s?.go ? s : null;
  }, [events, windowKey]);
  const mine = draft.key === windowKey ? draft : { key: windowKey ?? '', choosing: false, typed: '' };
  const others = useMemo(() => (session && everywhere.ok ? otherDishes(everywhere.data, session) : []), [everywhere, session]);

  const step = session && lunchStep(session, mine.choosing);
  const appeared = useRef(0);
  useEffect(() => {
    appeared.current = Date.now();
  }, [windowKey, step]);
  /** Runs an answer, unless its question has only just appeared. */
  const answer = (fn: () => void) => {
    if (Math.abs(Date.now() - appeared.current) >= DOUBLE_TAP_MS) fn();
  };

  const confirm = (outcome: MealOutcome, dishId: number | null, dishName: string | null) => {
    const input = session && confirmInput(session, outcome, dishId, dishName);
    if (input) answer(() => run(() => confirmMeal(input)));
  };

  return {
    session,
    step,
    busy,
    others,
    typed: mine.typed,
    open: (key) => {
      const can = askable(key);
      if (can) setWindowKey(key);
      return can;
    },
    close: () => setWindowKey(null),
    ate: () => confirm('ate_pick', session?.go?.dishId ?? null, session?.go?.dishName ?? null),
    chooseOther: () => answer(() => setDraft({ ...mine, choosing: true })),
    backToAsk: () => setDraft({ ...mine, choosing: false }),
    type: (typed) => setDraft({ ...mine, typed }),
    saveTyped: () => {
      const dish = typedDish(data, mine.typed);
      if (dish) confirm('ate_other', dish.dishId, dish.dishName);
    },
    ateOther: (id) => confirm('ate_other', id, data.dishes[id].name),
    didntGo: () => confirm('didnt_go', null, null),
    enjoy: (enjoyed) => {
      if (session) answer(() => run(() => append(enjoyDraft(session.windowKey, enjoyed))));
    },
    toToday,
    toMap,
  };
}
