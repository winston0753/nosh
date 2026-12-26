/** Small shared pieces for personal-mode screens. */

import React from 'react';
import { StyleSheet, TouchableOpacity, View, type ViewStyle } from 'react-native';
import Txt from '../taste/Txt';
import { INK } from '../taste/theme';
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
      <Txt w={primary ? 'display' : 'semibold'} style={[s.btnText, primary && s.primaryText]}>
        {label}
      </Txt>
    </TouchableOpacity>
  );
}

export function Heading({ children }: { children: string }) {
  return (
    <Txt w="display" style={s.h2} accessibilityRole="header">
      {children}
    </Txt>
  );
}

export function Tag({ label, highlight }: { label: string; highlight?: boolean }) {
  return (
    <View style={[s.tag, highlight && s.tagNew]}>
      <Txt w="semibold" style={s.tagText}>
        {label}
      </Txt>
    </View>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 22, lineHeight: 26, letterSpacing: -0.4, color: INK, marginTop: 14 },
  btn: {
    minHeight: 52,
    borderRadius: 26,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: C.orange },
  secondary: { backgroundColor: C.bg, borderWidth: 1.5, borderColor: C.ink },
  disabled: { opacity: 0.5 },
  btnText: { fontSize: 16, color: C.ink, textAlign: 'center' },
  primaryText: { color: '#fff', fontSize: 20 },
  tag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: C.soft, borderWidth: 1.5, borderColor: C.soft },
  // Small words never sit on orange: cream with an orange edge.
  tagNew: { backgroundColor: C.bg, borderColor: C.orange },
  tagText: { fontSize: 13, color: C.ink },
});
