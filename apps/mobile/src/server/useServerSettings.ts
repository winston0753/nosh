/** What You shows and changes on the server: food limits, loved dishes and the price limit. */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { ServerApi } from './api';
import { savePriceLimit } from './moveIn';
import { keys, QUERY } from './queries';
import type { DishSummary, FoodLimit, Onboarding } from './types';

export interface ServerSettings {
  /** Null until it is loaded. */
  onboarded: boolean | null;
  foodLimits: FoodLimit[];
  loved: DishSummary[];
  /** null is any price; undefined while it is not known. */
  priceLimitCents: number | null | undefined;
  error: unknown;
  /** Each resolves once the server has saved it, and throws a `ServerError` otherwise. */
  saveFoodLimits: (limits: FoodLimit[]) => Promise<void>;
  saveLoved: (dishIds: number[]) => Promise<void>;
  savePrice: (cents: number | null) => Promise<void>;
}

/** Null without an account. */
export function useServerSettings(api: ServerApi | null, userId: string | null): ServerSettings | null {
  const client = useQueryClient();
  // AuthProvider empties the query cache right after a sign-in is drawn.  What was asked for
  // before that would never be answered, so this asks one step later.
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => active && setSettled(userId));
    return () => {
      active = false;
    };
  }, [userId]);
  const enabled = api !== null && userId !== null && settled === userId;
  const onboarding = useQuery({ ...QUERY, queryKey: keys.onboarding(userId), enabled, queryFn: ({ signal }) => (api as ServerApi).getOnboarding(signal) });
  const schedule = useQuery({ ...QUERY, queryKey: keys.schedule(userId), enabled, queryFn: ({ signal }) => (api as ServerApi).getSchedule(signal) });
  const account = useRef<string | null>(null);
  useEffect(() => {
    account.current = userId;
    return () => {
      account.current = null;
    };
  }, [userId]);
  if (!api || userId === null) return null;

  const save = async (work: () => Promise<unknown>) => {
    await work();
    // The open pick may no longer fit: the server looks again when it is asked.
    if (account.current === userId) client.invalidateQueries({ queryKey: keys.all(userId) });
  };
  /** A PUT replaces both lists, so the other one is read first. */
  const change = (what: (now: Onboarding) => { limits?: FoodLimit[]; dishes?: number[] }) =>
    save(async () => {
      const now = await api.getOnboarding();
      const { limits = now.food_limits, dishes = now.loved_dishes.map((d) => d.id) } = what(now);
      await api.putOnboarding({ food_limits: limits, loved_dish_ids: dishes, completed: false });
    });

  return {
    onboarded: onboarding.data ? onboarding.data.state === 'complete' : null,
    foodLimits: onboarding.data?.food_limits ?? [],
    loved: onboarding.data?.loved_dishes ?? [],
    priceLimitCents: schedule.data?.meals.find((m) => m.meal_type === 'lunch')?.price_limit_cents,
    error: onboarding.error ?? schedule.error,
    saveFoodLimits: (limits) => change(() => ({ limits })),
    saveLoved: (dishes) => change(() => ({ dishes })),
    savePrice: (cents) => save(() => savePriceLimit(api, cents)),
  };
}
