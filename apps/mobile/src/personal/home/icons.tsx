/** Small line icons drawn with plain Views.  Decorative: the buttons that hold them carry the labels. */

import React from 'react';
import { StyleSheet, View } from 'react-native';

type Way = 'up' | 'down' | 'right';
const TURN: Record<Way, string> = { up: '-135deg', down: '45deg', right: '-45deg' };

export function Chevron({ way, color, size = 9, weight = 2.5 }: { way: Way; color: string; size?: number; weight?: number }) {
  // The corner is off center; nudge it so that it looks centered.
  const nudge = size * 0.22;
  const move = { up: [0, nudge], down: [0, -nudge], right: [-nudge, 0] }[way];
  return (
    <View style={{ transform: [{ translateX: move[0] }, { translateY: move[1] }] }}>
      <View
        style={{
          width: size, height: size, borderRightWidth: weight, borderBottomWidth: weight, borderColor: color,
          transform: [{ rotate: TURN[way] }],
        }}
      />
    </View>
  );
}

export function Cross({ color }: { color: string }) {
  return (
    <View style={styles.cross}>
      <View style={[styles.line, { backgroundColor: color, transform: [{ rotate: '45deg' }] }]} />
      <View style={[styles.line, { backgroundColor: color, transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  cross: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', width: 17, height: 2.2, borderRadius: 1 },
});
