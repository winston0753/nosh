/** What You shows and changes on the server: food limits, loved dishes and the price limit. */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { DEFAULT_LUNCH_MINUTE } from '../personal/mealWindow';
import type { ServerApi } from './api';
import { saveLunchTime, savePriceLimit } from './moveInSteps';
import { keys, QUERY } from './queries';
import { clockMinute } from './toCandidate';
import type { DishSummary, FoodLimit, Onboarding } from './types';

export interface ServerSettings {
  /** Undefined while they are not known, as below. */
  foodLimits: FoodLimit[] | undefined;
  loved: DishSummary[];
  /** null is any price; undefined while it is not known. */
  priceLimitCents: number | null | undefined;
  /** When lunch is, minutes after midnight. */
  lunchMinute: number | undefined;
  /** Something could not be loaded. */
  error: unknown;
  /** Each resolves once the server has saved it, and throws a `ServerError` otherwise. */
  saveFoodLimits: (limits: FoodLimit[]) => Promise<void>;
  saveLoved: (dishIds: number[]) => Promise<void>;
  /** Takes out one pin.  A dish enjoyed at lunch stays loved: the server cannot take that back. */
  removeLoved: (dishId: number) => Promise<void>;
  savePrice: (cents: number | null) => Promise<void>;
  saveTime: (minute: number) => Promise<void>;
}

/** Null without an account. */
export function useServerSettings(api: ServerApi | null, userId: string | null): ServerSettings | null {
  const client = useQueryClient();
  const enabled = api !== null && userId !== null;
  const onboarding = useQuery({ ...QUERY, queryKey: keys.onboarding(userId), enabled, queryFn: ({ signal }) => (api as ServerApi).getOnboarding(signal) });
  const schedule = useQuery({ ...QUERY, queryKey: keys.schedule(userId), enabled, queryFn: ({ signal }) => (api as ServerApi).getSchedule(signal) });
  const account = useRef<string | null>(null);
  /** One after another: each save reads what is there and sends all of it, so two at once would lose one. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    account.current = userId;
    return () => {
      account.current = null;
    };
  }, [userId]);
  if (!api || userId === null) return null;

  const save = <T,>(queryKey: readonly unknown[], work: () => Promise<T>): Promise<void> => {
    const mine = queue.current.then(async () => {
      const saved = await work();
      if (account.current !== userId) return;
      client.setQueryData(queryKey, saved); // at once, and also when the next look finds no connection
      // The open pick may no longer fit: the server looks again when it is asked.
      client.invalidateQueries({ queryKey: keys.all(userId) });
    });
    queue.current = mine.catch(() => undefined);
    return mine;
  };
  /** A PUT replaces both lists, so the other one is read first. */
  const change = (what: (now: Onboarding) => { limits?: FoodLimit[]; dishes?: number[] }) =>
    save(keys.onboarding(userId), async () => {
      const now = await api.getOnboarding();
      const { limits = now.food_limits, dishes = now.loved_dishes.map((d) => d.id) } = what(now);
      return api.putOnboarding({ food_limits: limits, loved_dish_ids: dishes, completed: false });
    });

  const lunch = schedule.data?.meals.find((m) => m.meal_type === 'lunch');
  return {
    foodLimits: onboarding.data?.food_limits,
    loved: onboarding.data?.loved_dishes ?? [],
    priceLimitCents: lunch?.price_limit_cents,
    lunchMinute: lunch && (clockMinute(lunch.local_window_start) ?? DEFAULT_LUNCH_MINUTE),
    error: onboarding.error ?? schedule.error,
    saveFoodLimits: (limits) => change(() => ({ limits })),
    saveLoved: (dishes) => change(() => ({ dishes })),
    removeLoved: (dishId) => change((now) => ({ dishes: now.loved_dishes.map((d) => d.id).filter((id) => id !== dishId) })),
    savePrice: (cents) => save(keys.schedule(userId), () => savePriceLimit(api, cents)),
    saveTime: (minute) => save(keys.schedule(userId), () => saveLunchTime(api, minute)),
  };
}
