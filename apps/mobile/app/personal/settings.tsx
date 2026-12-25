/** Settings on their own screen.  The You tab shows the same content. */

import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SettingsContent } from '../../src/personal/home/YouContent';
import { C } from '../../src/personal/theme';

export default function PersonalSettingsScreen() {
  return (
    // "handled": as on the You tab, for the sheets opened from here.
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
      <SettingsContent />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 20, gap: 10 },
});
