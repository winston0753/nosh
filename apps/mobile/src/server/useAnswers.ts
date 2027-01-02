/** The answers of the signed-in account that the server does not have yet, and what sends them (D078). */

import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import type { KeyValueStorage, PickSnapshot } from '../personal/events';
import { midSentence } from '../personal/taste/copy';
import { AnswerSender, type Answers, type KeptAnswer } from './answers';
import { ServerError, type ServerApi } from './api';
import { keys, showMeal } from './queries';
import type { ServerMeal } from './types';

export interface KeptAnswers extends Answers {
  /** Meals the server has taken since the app started, for while its lists are not there. */
  saved: readonly ServerMeal[];
  /** Resolves once it is safe on this phone. */
  keep: (answer: Omit<KeptAnswer, 'at' | 'meal' | 'enjoyment'>) => Promise<void>;
  /** False when nobody has the first answer of that lunch. */
  keepEnjoyment: (windowKey: string, enjoyed: boolean | null, known: () => { meal: ServerMeal; go: PickSnapshot } | null) => Promise<boolean>;
  /** Sends nothing until the way back is called. */
  hold: () => () => void;
}

export function refusedText({ answer, go, dish, meal }: KeptAnswer): [title: string, body: string] {
  const name = midSentence(answer ? go.dishName : (meal?.dish_name ?? dish?.name ?? go.dishName));
  return [
    'Your answer was not saved',
    `Nosh’s server did not take your answer about ${name} at ${go.restaurant}. It is no longer on this phone. If Nosh asks about that lunch again, please answer once more.`,
  ];
}

const NONE: Answers & { saved: readonly ServerMeal[] } = { list: [], late: false, saved: [] };

/** `api` is null while nothing may be sent. */
export function useAnswers(api: ServerApi | null, userId: string | null, storage: KeyValueStorage): KeptAnswers {
  const client = useQueryClient();
  const sender = useRef<AnswerSender | null>(null);
  const [state, setState] = useState<typeof NONE & { owner: string | null }>({ ...NONE, owner: null });

  useEffect(() => {
    if (!api || userId === null) return;
    let here = true;
    const mine = new AnswerSender(api, userId, storage, {
      onChange: (now) => setState((was) => ({ saved: was.owner === userId ? was.saved : [], ...now, owner: userId })),
      onSaved: async (meal) => {
        setState((was) => ({ ...was, saved: [meal, ...was.saved.filter((m) => m.id !== meal.id)] }));
        await showMeal(client, userId, meal, () => here);
      },
      onRefused: (kept) => {
        [keys.pending(userId), keys.meals(userId)].forEach((queryKey) => client.invalidateQueries({ queryKey }));
        Alert.alert(...refusedText(kept));
      },
    });
    sender.current = mine;
    mine.start().catch(() => console.warn('Nosh: could not read the answers kept on this phone.'));

    const front = AppState.addEventListener('change', (s) => {
      if (s === 'active') void mine.send();
    });
    // Only a browser says when it is online again.  On a phone, any request that works does.
    const offOnline = onlineManager.subscribe((online) => {
      if (online) void mine.send();
    });
    const offQueries = client.getQueryCache().subscribe((e) => {
      if (e.type === 'updated' && e.action.type === 'success' && !e.action.manual && e.query.queryKey[1] === userId) mine.reached();
    });
    return () => {
      here = false;
      sender.current = null;
      mine.stop();
      front.remove();
      offOnline();
      offQueries();
    };
  }, [api, userId, storage, client]);

  const ready = () => {
    if (!sender.current) throw new ServerError('server', 'no_account', null, 'Nobody is signed in');
    return sender.current;
  };
  /** The phone's storage is full or broken: nothing was kept, so nothing may look saved. */
  const safe = async <T,>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch {
      throw new ServerError('server', 'not_kept', null, 'The phone could not keep the answer');
    }
  };
  const keep = useCallback<KeptAnswers['keep']>(async (answer) => safe(ready().keep(answer)), []);
  const keepEnjoyment = useCallback<KeptAnswers['keepEnjoyment']>(async (...args) => safe(ready().keepEnjoyment(...args)), []);
  const hold = useCallback(() => sender.current?.hold() ?? (() => undefined), []);
  const { list, late, saved } = state.owner === userId ? state : NONE;
  return useMemo(() => ({ list, late, saved, keep, keepEnjoyment, hold }), [list, late, saved, keep, keepEnjoyment, hold]);
}
