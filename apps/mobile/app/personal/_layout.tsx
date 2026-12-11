/**
 * Personal mode (D051): the owner-only, on-device dish app.  Bundled San Mateo
 * data, on-device storage, a local reminder; no sign-in, no server.
 */

import * as Notifications from 'expo-notifications';
import { Redirect, router, Stack } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { SafeAreaView, StyleSheet, Text } from 'react-native';
import { bundledPilotData } from '../../src/personal/bundledData';
import { deviceStorage } from '../../src/personal/deviceStorage';
import { isPersonalMode } from '../../src/personal/mode';
import { setForegroundHandler, syncReminder } from '../../src/personal/notifications';
import { PersonalProvider, usePersonal } from '../../src/personal/PersonalProvider';
import { REMINDER_URL } from '../../src/personal/reminder';

export default function PersonalLayout() {
  if (!isPersonalMode) return <Redirect href="/" />;
  if (!bundledPilotData.ok) return <MissingData reason={bundledPilotData.reason} />;
  return (
    <PersonalProvider data={bundledPilotData} storage={deviceStorage}>
      <PersonalStack />
    </PersonalProvider>
  );
}

function PersonalStack() {
  const { ready, settings } = usePersonal();

  // Re-apply the reminder at launch (no prompt) so the schedule matches settings.
  const synced = useRef(false);
  useEffect(() => {
    if (!ready || synced.current) return;
    synced.current = true;
    setForegroundHandler();
    syncReminder(settings.reminder, false).catch(() => undefined);
  }, [ready, settings.reminder]);

  // Tapping the reminder opens Today.
  const lastResponse = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !lastResponse) return;
    const id = lastResponse.notification.request.identifier;
    const url = lastResponse.notification.request.content.data?.url;
    if (url === REMINDER_URL && handled.current !== id + lastResponse.notification.date) {
      handled.current = id + lastResponse.notification.date;
      router.navigate('/personal');
    }
  }, [ready, lastResponse]);

  if (!ready) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.muted}>Loading…</Text>
      </SafeAreaView>
    );
  }
  return (
    <Stack screenOptions={{ headerTintColor: '#c7361f' }}>
      <Stack.Screen name="index" options={{ title: 'Nosh', headerShown: false }} />
      <Stack.Screen name="onboarding" options={{ title: 'Dishes you enjoy' }} />
      <Stack.Screen name="confirm" options={{ title: 'After lunch', presentation: 'modal' }} />
      <Stack.Screen name="history" options={{ title: 'Journal' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
    </Stack>
  );
}

function MissingData({ reason }: { reason: 'missing' | 'invalid' }) {
  return (
    <SafeAreaView style={styles.center}>
      <Text style={styles.title}>
        {reason === 'missing' ? 'No dish data in this build' : 'The dish data looks wrong'}
      </Text>
      <Text style={styles.body}>
        Personal mode needs the San Mateo data file at apps/mobile/assets/pilot/data.json.
      </Text>
      <Text style={styles.body}>
        Run `npm run copy-pilot-data` in apps/mobile, then restart with `npx expo start -c`.
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  title: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, color: '#555', textAlign: 'center' },
  muted: { fontSize: 16, color: '#888' },
});
