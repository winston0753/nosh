/** An earlier lunch with Go and no after-meal answer yet: one line under the tabs. */

import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { dayLabel } from '../components/PendingBanner';
import type { MealSession } from '../events';
import { MAX_TEXT_SCALE, INK, ORANGE, SHEET } from '../taste/theme';
import Txt from '../taste/Txt';
import { Chevron } from './icons';

export const PENDING_HEIGHT = 44;

export default function PendingPill({ session }: { session: MealSession }) {
  const dish = session.go?.dishName ?? 'your pick';
  return (
    <Pressable
      style={styles.pill}
      onPress={() => router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } })}
      accessibilityRole="button"
      accessibilityLabel={`Lunch on ${dayLabel(session.windowKey)}. Did you eat ${dish}?`}
      testID="pending-banner"
    >
      <Txt w="semibold" numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.text}>
        {`${dayLabel(session.windowKey)}: did you eat ${dish}?`}
      </Txt>
      <Chevron way="right" color={INK} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: PENDING_HEIGHT, borderRadius: PENDING_HEIGHT / 2, borderWidth: 2, borderColor: ORANGE, backgroundColor: SHEET,
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, maxWidth: '100%',
  },
  text: { fontSize: 14.5, color: INK, flexShrink: 1 },
});
