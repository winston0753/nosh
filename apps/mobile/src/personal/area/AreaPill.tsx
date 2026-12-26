/** One line under the tabs, such as when picks come from another area than expected, which opens the choice of area. */

import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Chevron } from '../home/icons';
import { PENDING_HEIGHT } from '../home/PendingPill';
import { INK, MAX_TEXT_SCALE, ORANGE, SHEET } from '../taste/theme';
import Txt from '../taste/Txt';

export default function AreaPill({ text, why, hint = 'Changes your lunch area', onPress }: { text: string; why: string; hint?: string; onPress: () => void }) {
  return (
    <Pressable style={styles.pill} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${why}. ${text}`} accessibilityHint={hint} testID="area-pill">
      <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.text}>
        {text}
      </Txt>
      <Chevron way="right" color={INK} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: PENDING_HEIGHT, borderRadius: PENDING_HEIGHT / 2, borderWidth: 2, borderColor: ORANGE, backgroundColor: SHEET,
    flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16, maxWidth: '100%',
  },
  text: { fontSize: 14.5, color: INK, flexShrink: 1 },
});
