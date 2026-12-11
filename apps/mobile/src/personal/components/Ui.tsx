/** Small shared pieces for personal-mode screens. */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type ViewStyle } from 'react-native';
import { C } from '../theme';

interface ButtonProps {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary';
  disabled?: boolean;
  style?: ViewStyle;
  testID?: string;
  hint?: string;
}

export function Button({ label, onPress, kind = 'secondary', disabled, style, testID, hint }: ButtonProps) {
  const primary = kind === 'primary';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityHint={hint}
      testID={testID}
      style={[s.btn, primary ? s.primary : s.secondary, disabled && s.disabled, style]}
    >
      <Text style={[s.btnText, primary && s.primaryText]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Tag({ label, highlight }: { label: string; highlight?: boolean }) {
  return (
    <View style={[s.tag, highlight && s.tagNew]}>
      <Text style={[s.tagText, highlight && s.tagNewText]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  btn: {
    minHeight: 52,
    borderRadius: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: C.red },
  secondary: { backgroundColor: C.bg, borderWidth: 1.5, borderColor: C.line },
  disabled: { opacity: 0.5 },
  btnText: { fontSize: 16, fontWeight: '600', color: C.ink },
  primaryText: { color: '#fff', fontSize: 18 },
  tag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: C.soft },
  tagNew: { backgroundColor: C.sun },
  tagText: { fontSize: 13, fontWeight: '600', color: C.muted },
  tagNewText: { color: C.sunInk },
});
