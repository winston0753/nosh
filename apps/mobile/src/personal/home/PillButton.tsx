/** The taste map's buttons: a filled bar with big words, or an outlined one. */

import React from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { MAX_TEXT_SCALE } from '../taste/theme';
import Txt from '../taste/Txt';

interface Props {
  label: string;
  onPress: () => void;
  /** Fill and words; an outline when `fill` is left out. */
  fill?: string;
  ink: string;
  height?: number;
  size?: number;
  disabled?: boolean;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export default function PillButton({ label, onPress, fill, ink, height = 56, size = 20, disabled, hint, style, testID }: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        { minHeight: height, borderRadius: height / 2 },
        fill ? { backgroundColor: fill } : { borderWidth: 2, borderColor: ink },
        (pressed || disabled) && styles.dim,
        style,
      ]}
    >
      <Txt w={fill ? 'display' : 'bold'} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.label, { color: ink, fontSize: size }]}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  label: { textAlign: 'center' },
  dim: { opacity: 0.6 },
});
