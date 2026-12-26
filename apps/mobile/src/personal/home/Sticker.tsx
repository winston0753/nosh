/** A die-cut sticker, such as "New to you": sixteen soft points made of four turned squares (there is no SVG library). */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import Txt from '../taste/Txt';

const TURNS = [0, 22.5, 45, 67.5];

function Burst({ box, size, color }: { box: number; size: number; color: string }) {
  const side = size * 0.76;
  return TURNS.map((deg) => (
    <View
      key={deg}
      style={[
        styles.square,
        {
          left: (box - side) / 2, top: (box - side) / 2, width: side, height: side,
          borderRadius: side * 0.14, backgroundColor: color, transform: [{ rotate: `${deg}deg` }],
        },
      ]}
    />
  ));
}

interface Props {
  label: string;
  color: string;
  ink: string;
  /** Width of the box; the points reach a little past it. */
  size?: number;
  fontSize?: number;
  /** Degrees. */
  turn?: number;
}

export default function Sticker({ label, color, ink, size = 100, fontSize = 23, turn = 10 }: Props) {
  return (
    <View
      style={[styles.box, { width: size, height: size, transform: [{ rotate: `${turn}deg` }] }]}
      accessible
      accessibilityLabel={label.replace('\n', ' ')}
      testID="sticker"
    >
      <Burst box={size} size={size * 1.06} color="#ffffff" />
      <Burst box={size} size={size * 0.96} color={color} />
      <Txt w="display" allowFontScaling={false} style={[styles.text, { width: size * 0.8, color: ink, fontSize, lineHeight: fontSize * 1.04 }]}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  square: { position: 'absolute' },
  text: { textAlign: 'center', letterSpacing: -0.5 },
});
