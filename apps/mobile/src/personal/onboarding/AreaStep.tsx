/** Onboarding's first question: where lunch is, from the phone's location or picked by hand (D069). */

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { AreaRows, explain } from '../area/AreaSheet';
import type { Area } from '../area/areas';
import type { Found } from '../area/phone';
import Sheet from '../components/Sheet';
import BigBar from '../home/BigBar';
import { usePersonal } from '../PersonalProvider';
import { CREAM, INK, MAX_TEXT_SCALE, SHEET, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';

interface Props {
  height: number;
  locate: (ready: readonly Area[]) => Promise<Found>;
  onNext: () => void;
}

export default function AreaStep({ height, locate, onNext }: Props) {
  const { settings, area, readyAreas, elsewhere, locateArea, dropLook, setArea } = usePersonal();
  const [busy, setBusy] = useState(false);
  const [listing, setListing] = useState(false);
  const found = settings.area.follow;
  // Gone from this step: an answer that comes later must not change the area or show an alert.
  const drop = useRef(dropLook);
  useEffect(() => {
    drop.current = dropLook;
  });
  useEffect(() => () => drop.current(), []);

  const save = async (work: () => Promise<unknown>) => {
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
  const find = () =>
    save(async () => {
      explain(await locateArea(locate));
    });

  const [title, words] = !found
    ? ['Where’s lunch?', 'Nosh looks only while it’s open. Your phone works out the area’s name, and only the name is kept.']
    : elsewhere !== null
      ? ['Not there yet', `Nosh has no dishes ${elsewhere}. For now, picks come from ${area.name}.`]
      : [area.name, 'Picks come from here. When you open Nosh somewhere else, they move with you.'];

  return (
    <View style={[styles.sheet, { height }]} testID="area-step">
      <Txt w="display" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={styles.title} accessibilityRole="header" testID="area-title">
        {title}
      </Txt>
      <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} numberOfLines={4} adjustsFontSizeToFit style={styles.words} accessibilityLiveRegion="polite">
        {words}
      </Txt>
      <BigBar
        label={found ? (elsewhere !== null ? 'Continue' : 'That’s right') : busy ? 'Looking…' : 'Use my location'}
        fill={INK} ink={CREAM} disabled={busy} onPress={found ? onNext : find} testID={found ? 'area-continue' : 'area-locate'}
      />
      <Pressable onPress={() => setListing(true)} disabled={busy} style={styles.under} accessibilityRole="button" testID="area-pick">
        <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.link}>
          {found ? 'Pick another area' : 'Pick my area'}
        </Txt>
      </Pressable>
      <Sheet visible={listing} title="Pick your area" onClose={() => setListing(false)}>
        <AreaRows
          areas={readyAreas}
          selected={area.id}
          disabled={busy}
          onPick={(a) =>
            save(async () => {
              await setArea(a.id);
              setListing(false);
              onNext();
            })
          }
        />
        <Txt style={styles.note}>Other Bay Area towns are listed once Nosh has dishes there.</Txt>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 16,
    paddingHorizontal: 20, backgroundColor: SHEET,
  },
  title: { fontSize: 29, lineHeight: 35, letterSpacing: -1, color: INK },
  words: { fontSize: 16, lineHeight: 22, color: INK, marginTop: 6, height: 92 },
  note: { fontSize: 13.5, lineHeight: 18, color: SOFT },
  under: { height: 44, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 15, color: INK, textDecorationLine: 'underline' },
});
