/** Personal-mode settings: tastes, the weekday reminder, the daily reveal, and the data on this phone. */

import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, SafeAreaView, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import PrivacyPolicyLink from '../../src/components/PrivacyPolicyLink';
import { Button } from '../../src/personal/components/Ui';
import { mapTestEnabled } from '../../src/personal/mapTest/enabled';
import { syncReminder } from '../../src/personal/notifications';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { formatReminderTime, shiftReminder, type ReminderSettings } from '../../src/personal/reminder';
import { C } from '../../src/personal/theme';

export default function PersonalSettingsScreen() {
  const { data, settings, updateSettings, eraseAll } = usePersonal();
  const [busy, setBusy] = useState(false);
  const r = settings.reminder;

  const saveReminder = async (next: ReminderSettings, askPermission: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await updateSettings({ reminder: next });
      const ok = await syncReminder(next, askPermission);
      if (!ok && next.enabled) {
        await updateSettings({ reminder: { ...next, enabled: false } });
        Alert.alert(
          'Notifications are off',
          'Allow notifications for Nosh in iOS Settings, then turn the reminder on again.',
        );
      }
    } catch {
      Alert.alert('Could not update the reminder', 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const erase = () =>
    Alert.alert(
      'Erase Nosh data on this phone',
      'This removes your dishes, journal and settings from this phone. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Erase',
          style: 'destructive',
          onPress: async () => {
            await syncReminder({ ...r, enabled: false }, false).catch(() => undefined);
            await eraseAll();
            router.replace('/personal/onboarding');
          },
        },
      ],
    );

  const dishes = data.ok ? data.data.dishes : {};

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h2}>Dishes you enjoy</Text>
        <Text style={styles.body}>
          {settings.seeds.length
            ? settings.seeds.map((id) => dishes[id]?.name ?? `Dish ${id}`).join(', ')
            : 'None yet; picks lean on what is popular.'}
        </Text>
        <Text style={styles.hint}>Dishes you say you enjoyed after lunch are added automatically.</Text>
        <Button label="Change dishes" onPress={() => router.push({ pathname: '/personal/onboarding', params: { mode: 'edit' } })} />

        <Text style={styles.h2}>Lunch reminder</Text>
        <View style={styles.switchRow}>
          <Text style={styles.label}>Weekdays at {formatReminderTime(r)}</Text>
          <Switch
            value={r.enabled}
            disabled={busy}
            onValueChange={(v) => saveReminder({ ...r, enabled: v }, v)}
            trackColor={{ true: C.red }}
          />
        </View>
        <View style={styles.stepper}>
          <Button label="−15 min" disabled={busy} style={styles.flex} onPress={() => saveReminder(shiftReminder(r, -15), false)} />
          <Button label="+15 min" disabled={busy} style={styles.flex} onPress={() => saveReminder(shiftReminder(r, 15), false)} />
        </View>
        <Text style={styles.hint}>
          A notification from this phone, Monday to Friday, in the phone’s own time zone. It names that lunch’s pick.
        </Text>

        <Text style={styles.h2}>Today</Text>
        <View style={styles.switchRow}>
          <Text style={styles.label}>Turn over the pick at lunch</Text>
          <Switch
            value={settings.revealPick}
            disabled={busy}
            onValueChange={(v) => {
              updateSettings({ revealPick: v }).catch(() => Alert.alert('Could not save', 'Please try again.'));
            }}
            trackColor={{ true: C.red }}
            accessibilityLabel="Turn over the pick at lunch"
            testID="reveal-pick"
          />
        </View>
        <Text style={styles.hint}>Each lunch’s pick starts face down until you turn it over.</Text>

        <Text style={styles.h2}>About this build</Text>
        <Text style={styles.body}>
          Personal build. {data.ok ? `${data.data.area} data from ${data.data.built}. ` : ''}Menus come from restaurants’
          own websites; dish matches are generated and not reviewed. Everything you do in Nosh stays on this phone; there
          is no account and no server.
        </Text>
        <Text style={styles.hint}>
          Menus come from each restaurant’s own website; dish matches are generated and not yet reviewed, so check the
          menu before you go. Everything you do here stays on this phone.
        </Text>
        <PrivacyPolicyLink textStyle={styles.link} />
        <Button label="Erase Nosh data on this phone" onPress={erase} />

        {mapTestEnabled && (
          <>
            <Text style={styles.h2}>Developer</Text>
            <Button label="Map test (development only)" onPress={() => router.push('/personal/map-test')} />
            <Text style={styles.hint}>A trial of the new map. It saves nothing and is not in the TestFlight app.</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 20, gap: 10 },
  h2: { fontSize: 20, fontWeight: '800', color: C.ink, marginTop: 12 },
  body: { fontSize: 15, color: C.ink },
  hint: { fontSize: 13, color: C.muted },
  label: { fontSize: 16, color: C.ink },
  link: { fontSize: 15, color: C.ink, textDecorationLine: 'underline', paddingVertical: 8 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepper: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
