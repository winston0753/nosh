/** An earlier lunch with Go and no after-meal answer yet.  Part of the old lunch ticket; the new Today has `PendingPill`. */

import { router } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import type { MealSession, PickSnapshot } from '../events';

export function dayLabel(windowKey: string): string {
  const [date] = windowKey.split('#');
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export default function PendingBanner({ session }: { session: MealSession }) {
  const pick = session.go as PickSnapshot;
  return (
    <TouchableOpacity
      style={styles.banner}
      onPress={() => router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } })}
      accessibilityRole="button"
      testID="pending-banner"
    >
      <Text style={styles.title} numberOfLines={1}>
        Lunch on {dayLabel(session.windowKey)}
      </Text>
      <Text style={styles.body} numberOfLines={2}>
        Did you eat {pick.dishName} at {pick.restaurant}? Tap to tell Nosh.
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 22,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#f4b33c',
  },
  title: { fontWeight: '700', color: '#2a1606', fontSize: 14 },
  body: { color: '#2a1606', fontSize: 13 },
});
