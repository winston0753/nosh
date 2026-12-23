/** A dish as a cut-out painting with a flat shadow, or a pencil bowl when it has not been painted. */

import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { dishCut } from '../dishCuts';
import { SHEET } from '../taste/theme';

const BOWL = require('../../../assets/taste/bowl.png');

interface Props {
  dishId: number;
  label: string;
  size: number;
  shadow: string;
}

export default function DishCut({ dishId, label, size, shadow }: Props) {
  const source = dishCut(dishId);
  const square = { width: size, height: size };
  const offset = { left: size * 0.038, top: size * 0.05 };
  if (!source) {
    const disc = { width: size * 0.8, height: size * 0.8, borderRadius: size * 0.4 };
    return (
      <View style={[square, styles.center]} accessible accessibilityRole="image" accessibilityLabel={`${label}, not painted yet`} testID="pencil-bowl">
        <View style={[styles.under, disc, { left: size * 0.1 + offset.left, top: size * 0.1 + offset.top, backgroundColor: shadow }]} />
        <View style={[disc, styles.center, { backgroundColor: SHEET }]}>
          <Image source={BOWL} style={{ width: size * 0.66, height: size * 0.66 }} />
        </View>
      </View>
    );
  }
  return (
    <View style={square} accessible accessibilityRole="image" accessibilityLabel={`Painting of ${label}`} testID="painting">
      {/* The same picture in one flat color: a shadow that fits its outline exactly. */}
      <Image source={source} style={[styles.under, square, offset, { tintColor: shadow }]} />
      <Image source={source} style={square} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  under: { position: 'absolute' },
});
