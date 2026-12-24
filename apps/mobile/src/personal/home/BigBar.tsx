/** The widest button: a dark bar with big words, a picture on the left or an orange knob on the right. */

import React, { type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { dishCut } from '../dishCuts';
import { MAX_TEXT_SCALE, ORANGE, SHEET } from '../taste/theme';
import Txt from '../taste/Txt';
import { Chevron } from './icons';

const BOWL = require('../../../assets/taste/bowl.png');

interface Props {
  label: string;
  fill: string;
  ink: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shows this dish at the left end. */
  dishId?: number;
  /** At the right end; an orange knob with an arrow when left out. */
  icon?: ReactNode;
  testID?: string;
}

export default function BigBar({ label, fill, ink, onPress, disabled, dishId, icon, testID }: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => [styles.bar, { backgroundColor: fill }, dishId === undefined && styles.noPicture, (pressed || disabled) && styles.dim]}
    >
      {dishId !== undefined && (
        <View style={styles.thumb}>
          <Image source={dishCut(dishId) ?? BOWL} style={styles.picture} />
        </View>
      )}
      <Txt w="display" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.words, { color: ink }]}>
        {label}
      </Txt>
      {icon ?? (
        <View style={styles.knob}>
          <Chevron way="right" color="#ffffff" size={13} weight={3} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { height: 66, borderRadius: 33, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 4, paddingRight: 8 },
  noPicture: { paddingLeft: 26 },
  dim: { opacity: 0.6 },
  words: { flex: 1, fontSize: 25, letterSpacing: -0.5 },
  thumb: {
    width: 58, height: 58, borderRadius: 29, borderWidth: 3, borderColor: '#ffffff', backgroundColor: SHEET, alignItems: 'center',
    justifyContent: 'center',
  },
  picture: { width: 48, height: 48 },
  knob: { width: 50, height: 50, borderRadius: 25, backgroundColor: ORANGE, alignItems: 'center', justifyContent: 'center' },
});
