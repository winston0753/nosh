/**
 * A signed-in account: first what it still has to be asked, then every screen, with the
 * account's history, dishes and settings in the place of the phone's.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { journal, type KeyValueStorage } from '../personal/events';
import { PersonalContext, usePersonal, type PersonalContextValue } from '../personal/PersonalProvider';
import type { PilotData } from '../personal/types';
import { forgetAnswers } from './answers';
import type { ServerApi } from './api';
import { clearServerCache } from './cache';
import MoveIn, { WelcomeBack } from './MoveIn';
import { forgetAccount, markMoved, movedAccounts } from './moveInSteps';
import { keys, QUERY } from './queries';
import { reminderCame } from './reminderText';
import { ServerContext, type Account as AccountValue, type ServerValue } from './ServerContext';
import { withDishes } from './toCandidate';
import type { DishSummary } from './types';
import { useAnswers } from './useAnswers';
import { useServerSettings } from './useServerSettings';
import { useServerToday } from './useServerToday';
import Wait, { Failed } from './Wait';

interface Props {
  api: ServerApi;
  userId: string;
  data: PilotData;
  storage: KeyValueStorage;
  areasError: unknown;
  retryAreas: () => void;
  leave: (work?: () => Promise<void>) => Promise<void>;
  children: ReactNode;
}

const NOTHING: number[] = [];

export default function Account({ api, userId, data, storage, areasError, retryAreas, leave, children }: Props) {
  const phone = usePersonal();
  const client = useQueryClient();
  const { settings: mine, updateSettings, lunch, readyAreas } = phone;

  // --- May the screens open?
  const [moved, setMoved] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    movedAccounts(storage).then((all) => active && setMoved(all));
    return () => {
      active = false;
    };
  }, [storage]);
  const [done, setDone] = useState(false);
  const [arrived, setArrived] = useState(false);
  const onboarding = useQuery({ ...QUERY, queryKey: keys.onboarding(userId), queryFn: ({ signal }) => api.getOnboarding(signal) });
  const state = onboarding.data?.state;
  const known = phone.ready && moved !== null;
  const before = known && moved.includes(userId);
  // One that moved in here opens without a connection.  `pending` again means that its data was deleted.
  const open = known && mine.onboarded && (done || state === 'complete' || (before && state === undefined));
  useEffect(() => {
    if (open && !before) markMoved(storage, userId).then(setMoved).catch(() => undefined);
  }, [open, before, storage, userId]);

  // --- The account.
  const answers = useAnswers(open ? api : null, userId, storage);
  const today = useServerToday({
    api: open ? api : null,
    userId,
    data,
    area: phone.area,
    lunch,
    now: phone.now,
    holding: phone.holding,
    position: phone.position,
    reminded: reminderCame(lunch.key, mine.reminder, phone.now),
    reveal: { enabled: mine.revealPick, revealedWindow: mine.revealedWindow },
    onReveal: (revealedWindow) => {
      updateSettings({ revealedWindow }).catch(() => undefined); // it is face up on screen all the same
    },
    storage,
    answers,
  });
  const settings = useServerSettings(open ? api : null, userId);

  // --- Dishes that the server mentioned and the bundled data lacks.
  const [found, setFound] = useState<Record<number, DishSummary>>({});
  const remember = useCallback(
    (dishes: readonly DishSummary[]) =>
      setFound((was) => (dishes.every((d) => was[d.id]) ? was : { ...was, ...Object.fromEntries(dishes.map((d) => [d.id, d])) })),
    [],
  );
  const mentioned = today?.dishes;
  const here = phone.data.ok ? phone.data.data : data;
  const local = useMemo(() => withDishes(here, [...Object.values(found), ...(mentioned ?? [])]), [here, found, mentioned]);
  const everywhere = useMemo(() => withDishes(data, [...Object.values(found), ...(mentioned ?? [])]), [data, found, mentioned]);

  // The phone's old journal belongs to whoever moved in first.
  const older = useMemo(() => (moved?.[0] === userId ? journal(phone.events) : []), [moved, userId, phone.events]);

  const out = (work?: () => Promise<void>) => {
    if (open) router.dismissTo('/personal'); // so that the next sign-in does not start on an old screen
    return leave(work);
  };
  /** The phone's part of leaving for good.  The server's part is over by then, and cannot fail any more. */
  const wipe = async () => {
    try {
      await phone.eraseAll();
      await clearServerCache(storage);
    } finally {
      await forgetAnswers(storage, userId); // whatever else fails: they would be sent at the next sign-in
    }
  };
  /** Tells the server to erase.  Meanwhile no answer is started, which it would only refuse afterwards; one already on its way may still arrive. */
  const erase = async (work: () => Promise<void>) => {
    const goOn = answers.hold();
    try {
      await work();
    } catch (e) {
      goOn();
      throw e;
    }
  };
  const signOut = () => out();
  const account: AccountValue | null = today &&
    settings && {
      settings,
      journal: today.history,
      phoneJournal: older,
      arrived,
      unsent: answers.list.length > 0,
      retry: today.retry,
      signOut,
      eraseData: async () => {
        await erase(() => api.deleteData());
        await out(wipe);
      },
      deleteAccount: async () => {
        await erase(() => api.deleteAccount());
        await out(async () => {
          await wipe();
          await forgetAccount(storage, userId);
        });
      },
    };
  const value: ServerValue = { api, userId, today, answers, account, remember, signOut };

  const screens: PersonalContextValue = {
    ...phone,
    data: { ok: true, data: local },
    everywhere: { ok: true, data: everywhere },
    // Without areas there is nothing to look for yet.
    locateArea: (find) => (readyAreas.length ? phone.locateArea(find) : Promise.resolve({ kind: 'unknown' })),
    ...(today && {
      events: today.events,
      // Until the account's own are there, those that this phone moved in with.  After a second account they may be that one's.
      settings: { ...mine, seeds: settings?.foodLimits ? today.seeds : moved?.length === 1 && moved[0] === userId ? mine.seeds : NOTHING },
      updateSettings: async ({ seeds, ...rest }) => {
        if (seeds) await settings?.saveLoved(seeds);
        return updateSettings(rest);
      },
      removeLoved: async (dishId) => settings?.removeLoved(dishId),
      append: async (e) => {
        if (e.type === 'handoff') today.handoff(e.mode, e.app);
        return e.type === 'handoff';
      },
      markShown: async () => today.seen(),
    }),
  };

  const gate = () => {
    if (open) return children;
    const error = onboarding.isFetching ? null : (onboarding.error ?? (readyAreas.length ? null : areasError));
    if (error) {
      const retry = () => {
        onboarding.refetch();
        retryAreas();
      };
      return <Failed error={error} onRetry={retry} onSignOut={signOut} />;
    }
    if (!known || !onboarding.data || !readyAreas.length) return <Wait />;
    if (state === 'complete') return <WelcomeBack onDone={() => updateSettings({ onboarded: true })} />;
    return (
      <MoveIn
        api={api}
        userId={userId}
        storage={storage}
        data={local}
        scratch={moved.length > 0}
        again={before}
        limits={onboarding.data.food_limits}
        onDone={async (asked) => {
          if (asked) await updateSettings({ revealedWindow: lunch.key }); // the first pick comes face up
          await client.invalidateQueries({ queryKey: keys.onboarding(userId) });
          setMoved(await movedAccounts(storage));
          setArrived(asked);
          setDone(true);
        }}
      />
    );
  };

  return (
    <ServerContext.Provider value={value}>
      <PersonalContext.Provider value={screens}>{gate()}</PersonalContext.Provider>
    </ServerContext.Provider>
  );
}
