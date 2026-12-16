/**
 * Small line icons drawn with plain Views (the app has no SVG library).
 * They are decorative: the buttons that hold them carry the labels.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';

export function ChevronDown({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <View
      style={[
        styles.chevron,
        { width: size, height: size, borderColor: color, marginTop: -size / 2 },
      ]}
    />
  );
}

export function BookIcon({ color }: { color: string }) {
  return (
    <View style={[styles.book, { borderColor: color }]}>
      <View style={[styles.spine, { backgroundColor: color }]} />
    </View>
  );
}

export function GearIcon({ color, background }: { color: string; background: string }) {
  return (
    <View style={styles.gear}>
      {[0, 45, 90, 135].map((deg) => (
        <View key={deg} style={[styles.spoke, { backgroundColor: color, transform: [{ rotate: `${deg}deg` }] }]} />
      ))}
      <View style={[styles.hub, { backgroundColor: background }]} />
      <View style={[styles.ring, { borderColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  chevron: {
    borderRightWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '45deg' }],
  },
  book: { width: 16, height: 19, borderWidth: 1.8, borderRadius: 3 },
  spine: { position: 'absolute', left: 2.5, top: 0, bottom: 0, width: 1.8 },
  gear: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  spoke: { position: 'absolute', width: 2, height: 20, borderRadius: 1 },
  hub: { position: 'absolute', width: 13, height: 13, borderRadius: 7 },
  ring: { position: 'absolute', width: 8, height: 8, borderRadius: 4, borderWidth: 1.8 },
});
