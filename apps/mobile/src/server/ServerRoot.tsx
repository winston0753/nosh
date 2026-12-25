/**
 * Stands where `PersonalProvider` alone stands on the phone's own source (D074): it asks
 * for a sign-in, then gives the screens the account.  `Account.tsx` has what comes after.
 */

import { useQuery } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider';
import type { PilotDataResult } from '../personal/data';
import type { KeyValueStorage } from '../personal/events';
import { notificationsApi } from '../personal/notifications';
import { PersonalProvider } from '../personal/PersonalProvider';
import { applyReminders } from '../personal/reminder';
import { bumpReminderEpoch, enqueueReminderWork } from '../personal/reminderQueue';
import type { PilotData } from '../personal/types';
import Account from './Account';
import { ServerApi } from './api';
import { areasFrom, loadAreas, saveAreas } from './cache';
import DevSignIn from './DevSignIn';
import { keys, QUERY, useServerCacheGuard } from './queries';
import SignIn from './SignIn';
import Wait from './Wait';

interface Props {
  data: PilotDataResult;
  storage: KeyValueStorage;
  children: ReactNode;
}

export default function ServerRoot({ data, storage, children }: Props) {
  const { mode, status, userId, client, requestEmailCode, verifyEmailCode, signInLocal, signOut } = useAuth();
  useServerCacheGuard(status, userId, storage);
  const api = useMemo(() => client && new ServerApi(client), [client]);

  // AuthProvider empties the query cache when somebody signs in, after the effects of what
  // is below it.  Whatever asked the server by then would lose its answer.
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => active && setSettled(userId));
    return () => {
      active = false;
    };
  }, [userId]);

  // Whoever is signed out gets no more of the account's reminders.
  useEffect(() => {
    if (status !== 'signed-out') return;
    bumpReminderEpoch();
    enqueueReminderWork(() => applyReminders(notificationsApi, [])).catch(() => console.warn('Nosh: could not cancel the lunch reminders.'));
  }, [status]);

  const [leaving, setLeaving] = useState(false);
  /** Closes every screen first, then does `work` and signs out. */
  const leave = useCallback(
    async (work: () => Promise<void> = async () => undefined) => {
      setLeaving(true);
      try {
        await work();
      } finally {
        try {
          await signOut();
        } finally {
          setLeaving(false);
        }
      }
    },
    [signOut],
  );

  if (status === 'signed-out' && !leaving) {
    return mode === 'supabase' ? <SignIn onSend={requestEmailCode} onVerify={verifyEmailCode} /> : <DevSignIn onSignIn={signInLocal} />;
  }
  if (leaving) return <Wait words="Signing you out." />;
  if (!data.ok || !api || userId === null || settled !== userId) return <Wait />;
  return (
    <Areas key={userId} api={api} userId={userId} data={data.data} storage={storage} leave={leave}>
      {children}
    </Areas>
  );
}

interface AreasProps extends Omit<Props, 'data'> {
  api: ServerApi;
  userId: string;
  data: PilotData;
  leave: (work?: () => Promise<void>) => Promise<void>;
}

/** The areas that can be chosen are the server's; their names and points are the app's own. */
function Areas({ children, ...props }: AreasProps) {
  const { api, userId, data, storage } = props;
  const [stored, setStored] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    loadAreas(storage).then((ids) => active && setStored(ids));
    return () => {
      active = false;
    };
  }, [storage]);
  const ready = useQuery({
    ...QUERY,
    queryKey: keys.areas(userId),
    queryFn: async ({ signal }) => (await api.listAreas(signal)).filter((a) => a.ready).map((a) => a.id),
  });
  const { data: ids, error, refetch } = ready;
  useEffect(() => {
    if (ids) saveAreas(storage, ids).catch(() => undefined); // only means a wait at the next start
  }, [ids, storage]);
  const areas = useMemo(() => areasFrom(ids ?? stored ?? []), [ids, stored]);
  const bundle = useMemo<PilotDataResult>(() => ({ ok: true, data }), [data]);
  if (!stored) return <Wait />;
  return (
    <PersonalProvider data={bundle} storage={storage} areas={areas}>
      <Account {...props} areasError={error} retryAreas={refetch}>
        {children}
      </Account>
    </PersonalProvider>
  );
}
