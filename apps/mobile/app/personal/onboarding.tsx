/**
 * First-run onboarding (and later editing from Settings): pick a few dishes
 * you already enjoy from the dishes served in the bundled data, then choose
 * whether to get a weekday lunch reminder.
 */

import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DishVisual from '../../src/personal/components/DishVisual';
import { Button } from '../../src/personal/components/Ui';
import { searchDishes } from '../../src/personal/data';
import { syncReminder } from '../../src/personal/notifications';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { formatReminderTime } from '../../src/personal/reminder';
import Txt from '../../src/personal/taste/Txt';
import { C } from '../../src/personal/theme';

export default function OnboardingScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const editing = mode === 'edit';
  const { data, settings, updateSettings } = usePersonal();
  const [selected, setSelected] = useState<number[]>(settings.seeds);
  const [query, setQuery] = useState('');
  const [step, setStep] = useState<'dishes' | 'reminder'>('dishes');
  const [busy, setBusy] = useState(false);

  const results = useMemo(
    () => (data.ok ? searchDishes(data.data, query, selected, 40) : []),
    [data, query, selected],
  );
  if (!data.ok) return null;
  const dishes = data.data.dishes;

  const toggle = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const finish = async (remind: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const reminder = { ...settings.reminder, enabled: remind };
      await updateSettings({ seeds: selected, onboarded: true, reminder });
      if (remind) {
        const ok = await syncReminder(reminder, true);
        if (!ok) {
          await updateSettings({ reminder: { ...reminder, enabled: false } });
          Alert.alert(
            'Reminder is off',
            'Notifications are not allowed for Nosh. You can allow them in iOS Settings and turn the reminder on in Nosh Settings.',
          );
        }
      }
      router.replace('/personal');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    await updateSettings({ seeds: selected });
    router.back();
  };

  if (step === 'reminder') {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.pad}>
          <Txt w="display" style={styles.title}>A nudge before lunch?</Txt>
          <Txt style={styles.body}>
            Nosh can remind you at {formatReminderTime(settings.reminder)} on weekdays that today’s dish is ready. It’s a
            notification from this phone only; you can change the time or turn it off in Settings.
          </Txt>
          <Txt style={styles.body}>If you say yes, iOS will ask whether Nosh may send notifications.</Txt>
          <Button label="Yes, remind me" kind="primary" disabled={busy} onPress={() => finish(true)} />
          <Button label="Not now" disabled={busy} onPress={() => finish(false)} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        {!editing && <Txt w="display" style={styles.title}>Which dishes do you already enjoy?</Txt>}
        <Txt style={styles.body}>
          Pick a few. Nosh suggests dishes near downtown San Mateo that eat like these.
        </Txt>

        <View style={styles.chips}>
          {selected.map((id) => (
            <TouchableOpacity key={id} style={styles.chip} onPress={() => toggle(id)} accessibilityRole="button"
              accessibilityLabel={`Remove ${dishes[id]?.name ?? 'dish'}`}>
              <Txt w="semibold" style={styles.chipText}>{dishes[id]?.name ?? `Dish ${id}`} ✕</Txt>
            </TouchableOpacity>
          ))}
          {selected.length === 0 && <Txt style={styles.hint}>None picked yet.</Txt>}
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search: ramen, adobo, carnitas…"
          style={styles.input}
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
        {results.map((id) => (
          <TouchableOpacity key={id} style={styles.result} onPress={() => toggle(id)} accessibilityRole="button">
            <DishVisual dishId={id} name={dishes[id].name} country={dishes[id].country} size="small" />
            <View style={styles.resultText}>
              <Txt w="semibold" style={styles.resultName}>{dishes[id].name}</Txt>
              <Txt style={styles.hint}>{dishes[id].country}</Txt>
            </View>
            <Txt w="bold" style={styles.add}>Add</Txt>
          </TouchableOpacity>
        ))}
        {results.length === 0 && <Txt style={styles.hint}>No dish served here matches “{query}”.</Txt>}
      </ScrollView>
      <View style={styles.footer}>
        {editing ? (
          <Button label="Save" kind="primary" onPress={saveEdit} />
        ) : (
          <>
            <Button
              label={selected.length ? `Continue with ${selected.length}` : 'Pick at least one'}
              kind="primary"
              disabled={!selected.length}
              onPress={() => setStep('reminder')}
            />
            <TouchableOpacity onPress={() => setStep('reminder')} accessibilityRole="button">
              <Txt style={styles.skip}>Skip for now (picks lean on what’s popular)</Txt>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 20, gap: 12 },
  title: { fontSize: 32, lineHeight: 36, letterSpacing: -0.8, color: C.ink },
  body: { fontSize: 15, color: C.muted },
  hint: { fontSize: 13, color: C.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: C.soft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 14, color: C.ink },
  input: {
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 23,
    paddingHorizontal: 14,
    minHeight: 46,
    fontSize: 16,
    color: C.ink,
  },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  resultText: { flex: 1 },
  resultName: { fontSize: 16, color: C.ink },
  add: { color: C.red },
  footer: { padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: C.line },
  skip: { textAlign: 'center', color: C.muted, padding: 8 },
});
