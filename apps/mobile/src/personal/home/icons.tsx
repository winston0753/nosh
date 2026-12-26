/** Small line icons drawn with plain Views.  Decorative: the buttons that hold them carry the labels. */

import React from 'react';
import { StyleSheet, View } from 'react-native';

type Way = 'up' | 'down' | 'right' | 'left';
const TURN: Record<Way, string> = { up: '-135deg', down: '45deg', right: '-45deg', left: '135deg' };

export function Chevron({ way, color, size = 9, weight = 2.5 }: { way: Way; color: string; size?: number; weight?: number }) {
  // The corner is off center; nudge it so that it looks centered.
  const nudge = size * 0.22;
  const move = { up: [0, nudge], down: [0, -nudge], right: [-nudge, 0], left: [nudge, 0] }[way];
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

export function Check({ color, size = 20, weight = 3 }: { color: string; size?: number; weight?: number }) {
  return (
    <View style={[styles.cross, { width: size, height: size }]}>
      <View
        style={{
          width: size * 0.42, height: size * 0.78, borderRightWidth: weight, borderBottomWidth: weight, borderColor: color,
          transform: [{ translateY: -size * 0.1 }, { rotate: '42deg' }],
        }}
      />
    </View>
  );
}

export function Magnifier({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ width: size * 0.74, height: size * 0.74, borderRadius: size * 0.37, borderWidth: 2.4, borderColor: color }} />
      <View
        style={{
          position: 'absolute', left: size * 0.6, top: size * 0.76, width: size * 0.42, height: 2.6, borderRadius: 1.3,
          backgroundColor: color, transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cross: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', width: 17, height: 2.2, borderRadius: 1 },
});
