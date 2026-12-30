/**
 * Personal mode (D051): the owner-only, on-device dish app.  Bundled
 * data, on-device storage, a local reminder; no sign-in, no server.  With
 * EXPO_PUBLIC_NOSH_SOURCE=server the same screens show an account instead (D074).
 */

import * as Notifications from 'expo-notifications';
import { Redirect, router, Stack } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { useAreaSync } from '../../src/personal/area/useAreaSync';
import { bundledPilotData } from '../../src/personal/bundledData';
import { questionFor } from '../../src/personal/checkIn';
import { deviceStorage } from '../../src/personal/deviceStorage';
import { sessionFor } from '../../src/personal/events';
import { isPersonalMode } from '../../src/personal/mode';
import { PersonalFontProvider, useTasteFonts } from '../../src/personal/fonts';
import { setForegroundHandler } from '../../src/personal/notifications';
import { PersonalProvider, usePersonal } from '../../src/personal/PersonalProvider';
import { REMINDER_URL } from '../../src/personal/reminder';
import { C } from '../../src/personal/theme';
import Txt from '../../src/personal/taste/Txt';
import { useReminders } from '../../src/personal/source';
import { isServerSource } from '../../src/server/serverMode';

/** Gives the screens their data.  The server's asks for a sign-in first, and is loaded only in its own builds. */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- an import would load it in every build
const Root = isServerSource ? (require('../../src/server/ServerRoot') as typeof import('../../src/server/ServerRoot')).default : PersonalProvider;

export default function PersonalLayout() {
  if (!isPersonalMode) return <Redirect href="/" />;
  if (!bundledPilotData.ok) return <MissingData reason={bundledPilotData.reason} />;
  return (
    <PersonalFontProvider>
      <Root data={bundledPilotData} storage={deviceStorage}>
        <PersonalStack />
      </Root>
    </PersonalFontProvider>
  );
}

/** The clock moves every 30 seconds while the app is open. */
const STALE_MS = 60_000;

function PersonalStack() {
  const { ready, events, now, catchUp, onWay } = usePersonal();
  const fonts = useTasteFonts();

  useEffect(() => {
    if (ready) setForegroundHandler();
  }, [ready]);
  // Plan and schedule the lunch reminders at launch and whenever settings or history change.
  useReminders();
  useAreaSync();

  // Tapping the reminder opens Today, whichever tab the app was left on; the one after lunch also its question.
  const lastResponse = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !lastResponse) return;
    const id = lastResponse.notification.request.identifier;
    const { url, ask } = lastResponse.notification.request.content.data ?? {};
    if (url === REMINDER_URL && handled.current !== id + lastResponse.notification.date) {
      if (typeof ask === 'string') {
        if (onWay?.windowKey === ask) return; // its Go is saved in a moment
        // Woken by the tap, the app still has the time at which it fell asleep, and the
        // question would be refused, or closed again as soon as the clock moves on.
        if (Math.abs(Date.now() - now.getTime()) > STALE_MS) {
          catchUp();
          return;
        }
      }
      handled.current = id + lastResponse.notification.date;
      const question = typeof ask === 'string' ? questionFor(sessionFor(events, ask), now) : null;
      // Not `navigate`, which would open a second home on top of another screen.
      router.dismissTo({ pathname: '/personal', params: question ? { ask: `${question}~${handled.current}` } : { reminder: handled.current } });
    }
  }, [ready, lastResponse, events, now, catchUp, onWay]);

  if (!ready) {
    return (
      <SafeAreaView style={styles.center}>
        <Txt style={styles.muted}>Loading…</Txt>
      </SafeAreaView>
    );
  }
  return (
    <Stack
      screenOptions={{
        headerTintColor: C.ink,
        headerStyle: { backgroundColor: C.bg },
        headerShadowVisible: false,
        headerTitleStyle: fonts ? { fontFamily: fonts.display, fontSize: 19 } : undefined,
        contentStyle: { backgroundColor: C.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Nosh', headerShown: false, headerBackTitle: 'Back' }} />
      <Stack.Screen name="onboarding" options={{ title: 'Dishes you love', headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="confirm" options={{ headerShown: false, animation: 'none' }} />
      <Stack.Screen name="history" options={{ title: 'Journal' }} />
      <Stack.Screen name="account" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
    </Stack>
  );
}

function MissingData({ reason }: { reason: 'missing' | 'invalid' }) {
  return (
    <SafeAreaView style={styles.center}>
      <Txt w="display" style={styles.title}>
        {reason === 'missing' ? 'No dish data in this build' : 'The dish data looks wrong'}
      </Txt>
      <Txt style={styles.body}>
        Personal mode needs the dish data file at apps/mobile/assets/pilot/data.json.
      </Txt>
      <Txt style={styles.body}>
        Run `npm run copy-pilot-data` in apps/mobile, then restart with `npx expo start -c`.
      </Txt>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14, backgroundColor: C.bg },
  title: { fontSize: 22, color: C.ink, textAlign: 'center' },
  body: { fontSize: 15, color: C.muted, textAlign: 'center' },
  muted: { fontSize: 16, color: C.muted },
});
