/** The die-cut "New to you" sticker: sixteen soft points made of four turned squares (there is no SVG library). */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import Txt from '../taste/Txt';

const TURNS = [0, 22.5, 45, 67.5];

function Burst({ size, color }: { size: number; color: string }) {
  const side = size * 0.76;
  return TURNS.map((deg) => (
    <View
      key={deg}
      style={[
        styles.square,
        {
          left: (100 - side) / 2, top: (100 - side) / 2, width: side, height: side,
          borderRadius: side * 0.14, backgroundColor: color, transform: [{ rotate: `${deg}deg` }],
        },
      ]}
    />
  ));
}

export default function Sticker({ label, color, ink }: { label: string; color: string; ink: string }) {
  return (
    <View style={styles.box} accessible accessibilityLabel={label} testID="sticker">
      <Burst size={106} color="#ffffff" />
      <Burst size={96} color={color} />
      <Txt w="display" allowFontScaling={false} style={[styles.text, { color: ink }]}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: 100, height: 100, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '10deg' }] },
  square: { position: 'absolute' },
  text: { width: 76, fontSize: 23, lineHeight: 23, textAlign: 'center', letterSpacing: -0.5 },
});
