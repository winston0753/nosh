/** Where lunch is: the phone's location, or an area picked by hand.  Lists only areas that have dishes. */

import * as Linking from 'expo-linking';
import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import Sheet from '../components/Sheet';
import { Check } from '../home/icons';
import { usePersonal } from '../PersonalProvider';
import { INK, ORANGE, RULE, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';
import type { Area } from './areas';
import { findArea, type Found } from './phone';

/** Says why the phone's location could not be used; nothing when it could, or when the answer came too late. */
export function explain(found: Found | null) {
  if (found?.kind === 'rough') {
    Alert.alert('Nosh only sees roughly where you are', 'Turn on Precise Location for Nosh in iOS Settings, or pick your area here.');
  } else if (found?.kind === 'unknown') {
    Alert.alert('Could not find where you are', 'Try again in a moment, or pick your area here.');
  } else if (found?.kind === 'denied') locationOffAlert();
}

function locationOffAlert() {
  Alert.alert('Location is off for Nosh', 'You can allow it in iOS Settings, or pick your area here.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => Linking.openSettings().catch(() => undefined) },
  ]);
}

/** The areas under their county, with a tick on the one in use. */
export function AreaRows({ areas, selected, disabled, onPick }: { areas: readonly Area[]; selected: string; disabled?: boolean; onPick: (a: Area) => void }) {
  const groups = [...new Set(areas.map((a) => a.group))];
  return groups.map((g) => (
    <View key={g}>
      <Txt w="semibold" style={styles.group} accessibilityRole="header">
        {g}
      </Txt>
      {areas
        .filter((a) => a.group === g)
        .map((a) => {
          const on = a.id === selected;
          return (
            <Pressable key={a.id} onPress={() => onPick(a)} disabled={disabled} style={styles.row} accessibilityRole="button" accessibilityState={{ selected: on }} testID={`area-${a.id}`}>
              <Txt w={on ? 'bold' : 'medium'} style={styles.name}>
                {a.name}
              </Txt>
              {on && <Check color={ORANGE} size={18} weight={3} />}
            </Pressable>
          );
        })}
    </View>
  ));
}

export default function AreaSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { settings, area, readyAreas, elsewhere, locationOff, locateArea, setArea, stopFollowing } = usePersonal();
  const [busy, setBusy] = useState(false);
  const follow = settings.area.follow && !locationOff;

  const guarded = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch {
      Alert.alert('Could not save', 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const turn = (on: boolean) =>
    guarded(async () => {
      if (!on) return stopFollowing();
      explain(await locateArea((areas, places) => findArea(areas, places, true)));
    });

  return (
    <Sheet visible={visible} title="Where you eat lunch" onClose={onClose}>
      <View style={styles.between}>
        <View style={styles.grow}>
          <Txt w="bold" style={styles.name}>
            {busy && !follow ? 'Finding your area…' : 'Use my location'}
          </Txt>
          <Txt style={styles.hint}>Only while Nosh is open. Your phone works out the area and how far the walk is. Your position never leaves the phone, and only the area’s name is kept.</Txt>
        </View>
        <Switch value={follow} disabled={busy} onValueChange={turn} trackColor={{ true: ORANGE }} accessibilityLabel="Use my location" testID="area-follow" />
      </View>
      {elsewhere !== null && (
        <Txt style={styles.hint} testID="area-elsewhere">
          {`No dishes ${elsewhere} yet, so picks come from ${area.name}.`}
        </Txt>
      )}
      <AreaRows
        areas={readyAreas}
        selected={area.id}
        disabled={busy}
        onPick={(a) =>
          guarded(async () => {
            await setArea(a.id);
            onClose();
          })
        }
      />
      <Txt style={styles.hint}>Other Bay Area towns are listed once Nosh has dishes there.</Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14 },
  grow: { flex: 1, gap: 2 },
  group: { fontSize: 13.5, color: SOFT, marginTop: 8 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: RULE },
  name: { fontSize: 16.5, lineHeight: 21, color: INK, flexShrink: 1 },
  hint: { fontSize: 13.5, lineHeight: 18, color: SOFT },
});
