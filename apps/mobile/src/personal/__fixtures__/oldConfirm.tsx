/** The screen before the taste map version (D075), kept only so that a test can compare what the two record. */
/**
 * After-meal confirmation: "Did you eat it?" then "Did you enjoy it?".
 *
 * The step shown is derived from the stored events, so a double tap, a
 * reopened screen or a restart never records twice: the confirmation and the
 * enjoyment answer each have one deterministic event ID per meal window.
 * Tried and enjoyed are recorded separately (D033).
 */

import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, SafeAreaView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import DishVisual from '../components/DishVisual';
import { Button, Tag } from '../components/Ui';
import { eventIds, normalizeDishName, sessionFor, type MealOutcome } from '../events';
import { usePersonal } from '../PersonalProvider';
import Txt from '../taste/Txt';
import { C } from '../theme';

export default function ConfirmScreen() {
  const { windowKey } = useLocalSearchParams<{ windowKey?: string }>();
  const { data, events, append, confirmMeal } = usePersonal();
  const [choosingOther, setChoosingOther] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const session = useMemo(() => (windowKey ? sessionFor(events, windowKey) : null), [events, windowKey]);
  const pick = session?.go ?? null;

  const otherDishes = useMemo(() => {
    if (!data.ok || !pick) return [];
    const r = data.data.restaurants.find((x) => x.name === pick.restaurant);
    const ids = new Set<number>();
    for (const o of r?.offers ?? []) if (o.d !== pick.dishId && data.data.dishes[o.d]) ids.add(o.d);
    return [...ids].sort((a, b) => data.data.dishes[a].name.localeCompare(data.data.dishes[b].name));
  }, [data, pick]);

  if (!data.ok || !session || !pick || !windowKey) {
    return (
      <SafeAreaView style={styles.center}>
        <Txt w="display" style={styles.title}>Nothing to confirm</Txt>
        <Button label="Back to today" onPress={() => router.replace('/personal')} />
      </SafeAreaView>
    );
  }

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch {
      Alert.alert('Could not save', 'Nothing was recorded. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = (outcome: MealOutcome, dishId: number | null, dishName: string | null) =>
    run(() =>
      confirmMeal({
        windowKey,
        outcome,
        dishId,
        dishName,
        restaurant: pick.restaurant,
        pickDishId: pick.dishId,
        pickWasFirst: session.anotherCount === 0,
      }),
    );

  const confirmTyped = () => {
    const name = typed.trim();
    if (!name) return;
    const n = normalizeDishName(name);
    const match = Object.entries(data.data.dishes).find(([, d]) => normalizeDishName(d.name) === n);
    return confirm('ate_other', match ? Number(match[0]) : null, match ? match[1].name : name);
  };

  const enjoy = (enjoyed: boolean | null) =>
    run(() => append({ id: eventIds.enjoy(windowKey), type: 'enjoy', windowKey, enjoyed }));

  const done = session.confirm;
  const dish = data.data.dishes[pick.dishId];

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <DishVisual dishId={pick.dishId} name={pick.dishName} country={dish?.country ?? ''} role={dish?.role} size="small" />
        <Txt style={styles.sub}>
          You picked {pick.dishName} at {pick.restaurant}.
        </Txt>

        {!done && !choosingOther && (
          <>
            <Txt w="display" style={styles.title}>Did you eat it?</Txt>
            <Button label="Yes, I ate it" kind="primary" disabled={busy} testID="ate-pick"
              onPress={() => confirm('ate_pick', pick.dishId, pick.dishName)} />
            <Button label="I ate something else" disabled={busy} onPress={() => setChoosingOther(true)} />
            <Button label="I didn't go" disabled={busy} onPress={() => confirm('didnt_go', null, null)} />
          </>
        )}

        {!done && choosingOther && (
          <>
            <Txt w="display" style={styles.title}>What did you eat at {pick.restaurant}?</Txt>
            {otherDishes.map((id) => (
              <Button key={id} label={data.data.dishes[id].name} disabled={busy}
                onPress={() => confirm('ate_other', id, data.data.dishes[id].name)} />
            ))}
            <Txt style={styles.hint}>Not listed? Type it:</Txt>
            <TextInput
              value={typed}
              onChangeText={setTyped}
              placeholder="Dish name"
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={confirmTyped}
            />
            <Button label="Save" kind="primary" disabled={busy || !typed.trim()} onPress={confirmTyped} />
            <Button label="Back" disabled={busy} onPress={() => setChoosingOther(false)} />
          </>
        )}

        {done && (
          <View style={styles.result}>
            {done.outcome === 'didnt_go' ? (
              <Txt w="display" style={styles.title}>Got it. You didn’t go this time.</Txt>
            ) : (
              <>
                {done.isNew && (
                  <View style={styles.newBox}>
                    <Tag label="New to you!" highlight />
                    <Txt w="semibold" style={styles.newText}>{done.dishName} is a new dish for you. Nice.</Txt>
                  </View>
                )}
                <Txt w="display" style={styles.title}>
                  {session.enjoy ? 'Saved to your journal.' : `Did you enjoy ${done.dishName}?`}
                </Txt>
                {!session.enjoy && (
                  <>
                    <Button label="Yes" kind="primary" disabled={busy} onPress={() => enjoy(true)} testID="enjoy-yes" />
                    <Button label="No" disabled={busy} onPress={() => enjoy(false)} />
                    <Button label="Skip" disabled={busy} onPress={() => enjoy(null)} />
                  </>
                )}
              </>
            )}
            {(done.outcome === 'didnt_go' || session.enjoy) && (
              <Button label="Done" kind="primary" onPress={() => router.replace('/personal')} />
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  scroll: { padding: 20, gap: 12 },
  title: { fontSize: 30, lineHeight: 34, letterSpacing: -0.7, color: C.ink },
  sub: { fontSize: 15, color: C.muted },
  hint: { fontSize: 14, color: C.muted, marginTop: 8 },
  input: {
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 23,
    paddingHorizontal: 14,
    minHeight: 46,
    fontSize: 16,
    color: C.ink,
  },
  result: { gap: 12 },
  newBox: { backgroundColor: C.soft, borderRadius: 14, padding: 14, gap: 8 },
  newText: { fontSize: 16, color: C.ink },
});
