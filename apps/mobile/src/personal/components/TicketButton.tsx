/** Buttons on the cream ticket and the navy ground. */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, type ViewStyle } from 'react-native';
import { T } from '../theme';

type Kind = 'primary' | 'dark' | 'outline' | 'light' | 'text';

interface Props {
  label: string;
  onPress: () => void;
  kind?: Kind;
  disabled?: boolean;
  style?: ViewStyle;
  hint?: string;
  testID?: string;
}

export function TicketButton({ label, onPress, kind = 'outline', disabled, style, hint, testID }: Props) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityHint={hint}
      testID={testID}
      style={[styles.btn, styles[kind], disabled && styles.disabled, style]}
    >
      <Text style={[styles.label, labelStyles[kind]]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 46, borderRadius: 12, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: T.red },
  dark: { backgroundColor: T.ink },
  outline: { borderWidth: 1.5, borderColor: T.border },
  light: { backgroundColor: T.onGround, borderRadius: 25, minHeight: 50, paddingHorizontal: 22 },
  text: { minHeight: 44 },
  disabled: { opacity: 0.45 },
  label: { fontSize: 15, fontWeight: '600' },
});

const labelStyles = StyleSheet.create({
  primary: { color: '#fff', fontSize: 17, fontWeight: '700' },
  dark: { color: T.cream },
  outline: { color: T.ink },
  light: { color: T.ink, fontSize: 16, fontWeight: '700' },
  text: { color: T.onGround },
});
