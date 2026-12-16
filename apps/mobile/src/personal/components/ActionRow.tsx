/**
 * Under the ticket: Not today, a swipe hint, and Another.  These buttons are
 * the accessible path for the swipe.  Neither is a dislike.
 */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { T } from '../theme';

interface Props {
  disabled: boolean;
  /** Keep the row's height but hide it (while the Go undo runs). */
  hidden: boolean;
  onNotToday: () => void;
  onAnother: () => void;
}

export default function ActionRow({ disabled, hidden, onNotToday, onAnother }: Props) {
  return (
    <View
      style={[styles.row, hidden && styles.hidden]}
      pointerEvents={hidden ? 'none' : 'auto'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    >
      <TouchableOpacity
        onPress={onNotToday}
        disabled={disabled}
        style={styles.btn}
        accessibilityRole="button"
        accessibilityHint="Skips this lunch. Nothing is held against these dishes."
        accessibilityState={{ disabled }}
        testID="not-today"
      >
        <Text style={[styles.text, styles.muted]}>Not today</Text>
      </TouchableOpacity>
      <Text style={styles.hint} accessible={false} importantForAccessibility="no">
        Swipe for the next
      </Text>
      <TouchableOpacity
        onPress={onAnother}
        disabled={disabled}
        style={styles.btn}
        accessibilityRole="button"
        accessibilityHint="Shows the next pick. This one is not marked as a dislike."
        accessibilityState={{ disabled }}
        testID="another"
      >
        <Text style={styles.text}>Another</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 4 },
  hidden: { opacity: 0 },
  btn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 15, fontWeight: '600', color: T.onGround },
  muted: { color: T.onGroundMuted },
  hint: { flex: 1.4, fontSize: 12, color: T.onGroundFaint, textAlign: 'center' },
});
