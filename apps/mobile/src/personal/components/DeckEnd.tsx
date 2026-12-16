/** After the third pass: today's three are done; see them again or sit lunch out. */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSerif } from '../fonts';
import { T } from '../theme';
import { TicketButton } from './TicketButton';

interface Props {
  busy: boolean;
  onAgain: () => void;
  onNotToday: () => void;
}

export default function DeckEnd({ busy, onAgain, onNotToday }: Props) {
  const serif = useSerif();
  return (
    <View style={styles.box}>
      <Text style={[styles.title, serif ? { fontFamily: serif } : styles.titleFallback]} accessibilityRole="header">
        That’s today’s three.
      </Text>
      <Text style={styles.body}>
        Skipping a pick doesn’t count against it. Go through them again, or sit this lunch out.
      </Text>
      <TicketButton label="See the three again" kind="light" onPress={onAgain} disabled={busy} testID="see-again" />
      <TicketButton label="Not today" kind="text" onPress={onNotToday} disabled={busy} testID="deck-not-today" />
    </View>
  );
}

export const groundCardStyles = StyleSheet.create({
  box: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(243,231,214,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: 28,
  },
  title: { fontSize: 28, lineHeight: 33, color: T.onGround, textAlign: 'center' },
  titleFallback: { fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22, color: T.onGroundMuted, textAlign: 'center' },
});

const styles = groundCardStyles;
