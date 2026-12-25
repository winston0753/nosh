/**
 * The app's single owner of the signed-in session.
 *
 * Every screen reads the same state through `useAuth()`.  Whenever the
 * signed-in user changes (sign-in, sign-out, account switch) in-flight
 * queries are cancelled and the whole query cache is cleared, and query keys
 * are scoped by user ID (see `userKey` in ./queryKeys), so one account's data can never be
 * shown to another.
 *
 * Modes (see ./config): Supabase passwordless email codes, or the local-dev
 * UUID adapter that matches the API's AUTH_LOCAL_DEV=true mode.
 */

import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { NoshClient } from '../api/client';
import type { AuthMode } from './config';
import { supabase as defaultSupabase } from './supabase';

const DEV_TOKEN_KEY = 'nosh_dev_token';
/** Who was signed in last, for `keepOffline`.  Only the account's number. */
const LAST_USER_KEY = 'nosh_last_user';

/** Signing out waits this long for the network.  Without a connection an old session is tried again for half a minute. */
export const SIGN_OUT_MS = 4000;

/**
 * Ends this phone's session.  Supabase tells its server first, and when it cannot renew
 * an old session for that, it gives up and keeps it: the next start would sign the user
 * back in.  So whatever comes back, the session is removed here.
 */
async function endSession(supabase: SupabaseClient): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((done) => {
    timer = setTimeout(() => done(false), SIGN_OUT_MS);
  });
  // Local scope: end this device's session even if the network is down.
  const ended = supabase.auth.signOut({ scope: 'local' }).then(
    ({ error }) => !error,
    () => false,
  );
  const clean = await Promise.race([ended, late]);
  clearTimeout(timer);
  // Private, because Supabase has no public way.  It also stops a renewal under way from saving its result.
  if (!clean) await supabase.auth['_removeSession']();
}

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

export interface AuthContextValue {
  mode: AuthMode;
  status: AuthStatus;
  userId: string | null;
  client: NoshClient | null;
  /** Supabase mode: email a one-time sign-in code. */
  requestEmailCode: (email: string) => Promise<void>;
  /** Supabase mode: exchange the emailed code for a session. */
  verifyEmailCode: (email: string, code: string) => Promise<void>;
  /** Local-dev mode: sign in as the given user UUID. */
  signInLocal: (userId: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

interface Props {
  children: ReactNode;
  /** Injected in tests; defaults to the app's client (null in local-dev mode). */
  supabase?: SupabaseClient | null;
  /**
   * Without a connection an old session cannot be renewed, and Supabase then reports none.
   * With this the user stays signed in and the app can show what it has; requests
   * fail as offline until the session is renewed (D074).
   */
  keepOffline?: boolean;
}

export function AuthProvider({ children, supabase = defaultSupabase, keepOffline = false }: Props) {
  const queryClient = useQueryClient();
  const mode: AuthMode = supabase ? 'supabase' : 'local-dev';
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [userId, setUserId] = useState<string | null>(null);

  const applyUser = useCallback((id: string | null) => {
    setUserId(id);
    setStatus(id ? 'signed-in' : 'signed-out');
  }, []);

  // Restore the stored session and follow later auth events.
  useEffect(() => {
    let active = true;
    if (supabase) {
      const restore = async () => {
        const last = keepOffline ? await SecureStore.getItemAsync(LAST_USER_KEY).catch(() => null) : null;
        // At once: finding out that there is no connection takes long.
        if (last && active) applyUser(last);
        const { data, error } = await supabase.auth.getSession();
        if (!active || (last && !data.session && isAuthRetryableFetchError(error))) return;
        applyUser(data.session?.user.id ?? null);
      };
      restore();
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        // The first event cannot tell "no connection" from "signed out"; `restore` can.
        if (keepOffline && event === 'INITIAL_SESSION' && !session) return;
        if (active) applyUser(session?.user.id ?? null);
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    }
    SecureStore.getItemAsync(DEV_TOKEN_KEY).then((stored) => {
      if (active) applyUser(stored);
    });
    return () => {
      active = false;
    };
  }, [supabase, applyUser, keepOffline]);

  useEffect(() => {
    if (!keepOffline || !supabase || status === 'loading') return;
    const save = userId ? SecureStore.setItemAsync(LAST_USER_KEY, userId) : SecureStore.deleteItemAsync(LAST_USER_KEY);
    save.catch(() => undefined); // only means a wait at the next start without a connection
  }, [keepOffline, supabase, status, userId]);

  // Drop every cached query whenever the signed-in user changes.
  const previousUserId = useRef<string | null>(null);
  useEffect(() => {
    if (status === 'loading') return;
    if (previousUserId.current !== userId) {
      void queryClient.cancelQueries();
      queryClient.clear();
      previousUserId.current = userId;
    }
  }, [status, userId, queryClient]);

  const client = useMemo(() => {
    if (!userId) return null;
    if (supabase) {
      return new NoshClient(async () => {
        const { data } = await supabase.auth.getSession();
        // Never another account's: a request can still run while somebody else signs in.
        return data.session?.user.id === userId ? data.session.access_token : null;
      });
    }
    return new NoshClient(userId);
  }, [supabase, userId]);

  const requestEmailCode = useCallback(
    async (email: string) => {
      if (!supabase) throw new Error('Email sign-in is not configured.');
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizeEmail(email),
        options: { shouldCreateUser: true },
      });
      if (error) throw error;
    },
    [supabase],
  );

  const verifyEmailCode = useCallback(
    async (email: string, code: string) => {
      if (!supabase) throw new Error('Email sign-in is not configured.');
      const { data, error } = await supabase.auth.verifyOtp({
        email: normalizeEmail(email),
        token: code.trim(),
        type: 'email',
      });
      if (error) throw error;
      applyUser(data.session?.user.id ?? null);
    },
    [supabase, applyUser],
  );

  const signInLocal = useCallback(
    async (id: string) => {
      if (supabase) throw new Error('Local sign-in is disabled when Supabase is configured.');
      const trimmed = id.trim();
      await SecureStore.setItemAsync(DEV_TOKEN_KEY, trimmed);
      applyUser(trimmed);
    },
    [supabase, applyUser],
  );

  const signOut = useCallback(async () => {
    if (supabase) {
      await endSession(supabase);
    } else {
      await SecureStore.deleteItemAsync(DEV_TOKEN_KEY);
    }
    applyUser(null);
  }, [supabase, applyUser]);

  const value = useMemo<AuthContextValue>(
    () => ({
      mode,
      status,
      userId,
      client,
      requestEmailCode,
      verifyEmailCode,
      signInLocal,
      signOut,
    }),
    [mode, status, userId, client, requestEmailCode, verifyEmailCode, signInLocal, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.');
  return value;
}
