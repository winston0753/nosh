/** Today without a ticket: lunch skipped (with Undo) or nothing open. */

import React from 'react';
import { Text, View } from 'react-native';
import { useSerif } from '../fonts';
import { groundCardStyles as styles } from './DeckEnd';
import { TicketButton } from './TicketButton';

interface Props {
  title: string;
  body: string;
  action?: { label: string; onPress: () => void; testID?: string };
  busy: boolean;
}

export default function StateCard({ title, body, action, busy }: Props) {
  const serif = useSerif();
  return (
    <View style={styles.box}>
      <Text style={[styles.title, serif ? { fontFamily: serif } : styles.titleFallback]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      {action && (
        <TicketButton label={action.label} kind="light" onPress={action.onPress} disabled={busy} testID={action.testID} />
      )}
    </View>
  );
}
