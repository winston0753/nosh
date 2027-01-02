/**
 * What the screens ask the server source for.  `ServerRoot` fills it once for the whole
 * app; `personal/source.ts` hands these hooks to the screens in place of the phone's own.
 */

import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { JournalEntry } from '../personal/events';
import type { AfterLunch } from '../personal/home/useAfterLunch';
import { hasNotificationPermission, notificationsApi, onReminderPermissionGranted } from '../personal/notifications';
import { CHECK_SPELLING, type DishSearch } from '../personal/onboarding/useDishSearch';
import { usePersonal } from '../personal/PersonalProvider';
import { applyReminders } from '../personal/reminder';
import { enqueueReminderWork, reminderEpoch } from '../personal/reminderQueue';
import type { PilotData } from '../personal/types';
import type { Today } from '../personal/useToday';
import type { ServerApi } from './api';
import { keys, QUERY } from './queries';
import { serverReminders } from './reminderText';
import { screenToday } from './screenToday';
import type { DishSummary } from './types';
import type { KeptAnswers } from './useAnswers';
import { useServerMeals } from './useServerMeals';
import type { ServerSettings } from './useServerSettings';
import type { ServerToday } from './useServerToday';

/** The account as You, the journal and the home screen show it. */
export interface Account {
  settings: ServerSettings;
  journal: ServerToday['history'];
  /** Lunches from before the account, only on this phone.  Read only. */
  phoneJournal: JournalEntry[];
  /** The questions of a new account were just answered: home starts on the map. */
  arrived: boolean;
  /** Some answers after lunch are only on this phone (D078). */
  unsent: boolean;
  retry: () => void;
  signOut: () => Promise<void>;
  /** The server's data, then the phone's, then the sign-in on this phone.  Throws when the server did not say that it is done. */
  eraseData: () => Promise<void>;
  /** The same, and the account itself. */
  deleteAccount: () => Promise<void>;
}

export interface ServerValue {
  api: ServerApi;
  userId: string;
  /** Null until the first questions are answered. */
  today: ServerToday | null;
  answers: KeptAnswers;
  account: Account | null;
  /** Adds dishes that the bundled data may lack. */
  remember: (dishes: readonly DishSummary[]) => void;
  signOut: () => Promise<void>;
}

export const ServerContext = createContext<ServerValue | null>(null);

function useServer(): ServerValue {
  const v = useContext(ServerContext);
  if (!v) throw new Error('The server source needs <ServerRoot>.');
  return v;
}

/** Null on the screens that come before the first pick, such as onboarding. */
export const useServerAccount = (): Account | null => useServer().account;

export function useServerLunch(): Today | null {
  const { today, signOut } = useServer();
  return today && screenToday(today, signOut);
}

export function useServerQuestions(input: { data: PilotData; busy: boolean; run: Today['run']; toToday: () => void; toMap: () => void }): AfterLunch {
  const { api, userId, today, answers, remember } = useServer();
  const { now } = usePersonal();
  const { data, ...rest } = input;
  const lunch = useServerMeals({ api: today && api, userId, events: today?.events ?? [], accepted: today?.accepted ?? null, answers, now, ...rest });
  const { otherDishes, others } = lunch;
  useEffect(() => remember(otherDishes), [remember, otherDishes]);
  return { ...lunch, others: others.filter((id) => data.dishes[id]) }; // a new dish is there one step later
}

const DEBOUNCE_MS = 1000;

/** Keeps the scheduled reminders in step with the server's pick.  It only reads what the phone has: planning asks the server for nothing. */
export function useServerReminders(): void {
  const { settings, lunch } = usePersonal();
  const { today } = useServer();
  const [permissionTick, setPermissionTick] = useState(0);
  useEffect(() => onReminderPermissionGranted(() => setPermissionTick((n) => n + 1)), []);

  const { reminder } = settings;
  const events = today?.events;
  const view = today?.view;
  const pick = view && 'pick' in view ? view.pick : null;
  // The words only change with these, and a pick is a new object at every look.
  const pickKey = pick && `${pick.dishId}@${pick.restaurant.name}@${pick.openUntil}`;
  const nothing = view?.kind === 'closed' || view?.kind === 'third';
  const waiting = !today || (view?.kind === 'waiting' && !today.problem);
  useEffect(() => {
    if (waiting || !events) return;
    const timer = setTimeout(() => {
      const epoch = reminderEpoch();
      enqueueReminderWork(async () => {
        const allowed = reminder.enabled && (await hasNotificationPermission());
        const open = { windowKey: lunch.key, pick, nothing };
        const plan = allowed ? serverReminders({ reminder, now: new Date(), events, open }) : [];
        if (epoch === reminderEpoch()) await applyReminders(notificationsApi, plan); // else signed out meanwhile
      }).catch(() => console.warn('Nosh: could not schedule the lunch reminders.'));
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pickKey stands for the pick
  }, [waiting, reminder, events, pickKey, nothing, lunch.key, permissionTick]);
}

/** Dishes offered for pinning. */
const SHELF = 40;

/**
 * The data onboarding shows its dishes from: the server's well-known ones, as if one
 * restaurant served them all.  Until they are there, or without a connection, the bundled ones.
 */
export function useServerShelf(data: PilotData): PilotData {
  const { api, userId, remember } = useServer();
  const known = useQuery({ ...QUERY, queryKey: keys.known(userId), queryFn: ({ signal }) => api.listKnownDishes(SHELF, signal), staleTime: Infinity }).data;
  useEffect(() => {
    if (known) remember(known);
  }, [known, remember]);
  return useMemo(() => {
    if (!known?.length || !known.every((d) => data.dishes[d.id])) return data;
    const offers = known.map((d) => ({ d: d.id, names: [d.name], price: null }));
    return { ...data, restaurants: [{ name: '', address: '', cuisine: '', website: null, hours: {}, offers }] };
  }, [data, known]);
}

const TYPING_MS = 300;

/** Looks through the server's whole catalog, a moment after the last key.  `data` is the shelf. */
export function useServerSearch(data: PilotData, query: string): DishSearch {
  const { api, userId, remember } = useServer();
  const typed = query.trim();
  const [words, setWords] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setWords(typed), TYPING_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const asks = words.length >= 2;
  const found = useQuery({ ...QUERY, queryKey: keys.search(userId, words), enabled: asks, queryFn: ({ signal }) => api.searchDishes(words, SHELF, signal) });
  const dishes = found.data;
  useEffect(() => {
    if (dishes) remember(dishes);
  }, [dishes, remember]);

  if (typed.length < 2) return { hits: data.restaurants.flatMap((r) => r.offers.map((o) => o.d)).slice(0, SHELF), heading: 'Dishes many people know', none: null };
  if (words !== typed || (found.isFetching && !dishes)) return { hits: [], heading: 'Looking…', none: null };
  if (!dishes) return { hits: [], heading: 'Nosh could not search. Check your connection, then type again.', none: null };
  const hits = dishes.map((d) => d.id).filter((id) => data.dishes[id]);
  return {
    hits,
    heading: dishes.length === 1 ? '1 match' : dishes.length < SHELF ? `${dishes.length} matches` : `The first ${SHELF} matches`,
    none: dishes.length ? null : { title: `Nosh does not know “${typed}”`, words: CHECK_SPELLING },
  };
}
