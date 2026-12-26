/** What the server's hooks share: query keys for one account, and the account's meals as phone events. */

import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { userKey } from '../auth/queryKeys';
import type { KeyValueStorage, NoshEvent } from '../personal/events';
import type { PilotData } from '../personal/types';
import type { ServerApi } from './api';
import { clearServerCache } from './cache';
import { goEvent, goFrom, mealEvents } from './toCandidate';
import type { DishSummary, PendingMeal, ServerMeal } from './types';

export const keys = {
  /** Everything of one account. */
  all: (userId: string | null) => userKey(userId, 'server'),
  day: (userId: string | null, windowKey: string) => userKey(userId, 'server', 'day', windowKey),
  pending: (userId: string | null) => userKey(userId, 'server', 'pending'),
  meals: (userId: string | null) => userKey(userId, 'server', 'meals'),
  others: (userId: string | null, proposalId: string | null) => userKey(userId, 'server', 'others', proposalId),
  onboarding: (userId: string | null) => userKey(userId, 'server', 'onboarding'),
  areas: (userId: string | null) => userKey(userId, 'server', 'areas'),
  known: (userId: string | null) => userKey(userId, 'server', 'known'),
  search: (userId: string | null, words: string) => userKey(userId, 'server', 'search', words),
  schedule: (userId: string | null) => userKey(userId, 'server', 'schedule'),
};

/** `ServerApi` repeats what may be repeated, so the query must not do it again.  Only the server itself says whether it can be reached. */
export const QUERY = { retry: false, networkMode: 'always', staleTime: 60_000 } as const;

/** Lunches with a Go and no answer, and every one seen since the app started: the server forgets the pick once it is answered. */
export interface PendingMeals {
  open: PendingMeal[];
  seen: Record<string, PendingMeal>;
}

const lunches = <T extends { meal_window_key: string }>(meals: readonly T[]) => meals.filter((m) => m.meal_window_key.endsWith('#lunch'));

export function useMeals(api: ServerApi | null, userId: string | null, client: QueryClient) {
  const enabled = api !== null && userId !== null;
  const pending = useQuery({
    ...QUERY,
    queryKey: keys.pending(userId),
    enabled,
    queryFn: async ({ signal }): Promise<PendingMeals> => {
      const open = await (api as ServerApi).listPending(signal);
      const before = client.getQueryData<PendingMeals>(keys.pending(userId))?.seen;
      return { open, seen: { ...before, ...Object.fromEntries(open.map((m) => [m.proposal_id, m])) } };
    },
  });
  const meals = useQuery({ ...QUERY, queryKey: keys.meals(userId), enabled, queryFn: ({ signal }) => (api as ServerApi).listMeals(signal) });
  return { pending, meals };
}

/** Every lunch the server knows, as the events the phone would have.  `minute` is when lunch is. */
export function historyEvents(
  meals: readonly ServerMeal[],
  pending: PendingMeals | undefined,
  loved: readonly DishSummary[],
  data: PilotData,
  minute: number,
): NoshEvent[] {
  const had = new Set([...loved.map((d) => d.id), ...meals.flatMap((m) => m.dish?.id ?? [])]);
  const answered = new Set(meals.map((m) => m.proposal_id));
  const at = (m: PendingMeal) => `${m.meal_window_key.split('#')[0]}T12:00:00.000Z`;
  return [
    ...lunches(meals).flatMap((m) => {
      const pick = pending?.seen[m.proposal_id];
      return [goEvent(m.meal_window_key, m.confirmed_at, goFrom(pick ?? m, data, minute, m.outcome === 'ate_pick' && m.is_new)), ...mealEvents(m)];
    }),
    ...lunches(pending?.open ?? [])
      .filter((m) => !answered.has(m.proposal_id))
      .map((m) => goEvent(m.meal_window_key, at(m), goFrom(m, data, minute, !had.has(m.dish.id)))),
  ];
}

/** Every dish in what the server sent, to add to the bundled data. */
export function useDishes(...lists: readonly (readonly DishSummary[] | undefined)[]): DishSummary[] {
  const key = lists.flatMap((l) => l?.map((d) => d.id) ?? []).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the numbers stand for the dishes, which are new objects each time
  return useMemo(() => [...new Map(lists.flatMap((l) => l ?? []).map((d) => [d.id, d])).values()], [key]);
}

/**
 * For the layout, above every screen: on sign-out and account switch, removes what the
 * phone keeps of the last account's lunch.  AuthProvider clears the query cache itself.
 */
export function useServerCacheGuard(status: 'loading' | 'signed-out' | 'signed-in', userId: string | null, storage: KeyValueStorage): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (status === 'loading') return;
    const left = userId === null || (last.current !== null && last.current !== userId);
    last.current = userId;
    if (left) clearServerCache(storage).catch(() => console.warn('Nosh: could not remove the saved lunch.'));
  }, [status, userId, storage]);
}
