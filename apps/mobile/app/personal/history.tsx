/** Journal: dishes eaten (newest first) and restaurants been to, from the on-device log. */

import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { journal, restaurantVisits } from '../../src/personal/events';
import { Heading, JournalRows } from '../../src/personal/home/YouContent';
import { usePersonal } from '../../src/personal/PersonalProvider';
import Txt from '../../src/personal/taste/Txt';
import { C } from '../../src/personal/theme';

export default function HistoryScreen() {
  const { events } = usePersonal();
  const entries = useMemo(() => journal(events), [events]);
  const places = useMemo(() => restaurantVisits(events), [events]);
  const newCount = entries.filter((e) => e.isNew).length;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll} contentInsetAdjustmentBehavior="automatic">
      <Txt style={styles.meta}>
        {entries.length} {entries.length === 1 ? 'dish' : 'dishes'} logged · {newCount} new to you · {places.length}{' '}
        {places.length === 1 ? 'restaurant' : 'restaurants'}
      </Txt>
      <Heading>Dishes you’ve eaten</Heading>
      {entries.length === 0 && (
        <Txt style={styles.meta}>Nothing yet. Slide to go on a pick, then tell Nosh what you ate.</Txt>
      )}
      <JournalRows entries={entries} />
      <Heading>Restaurants you’ve been to</Heading>
      {places.length === 0 && <Txt style={styles.meta}>None yet.</Txt>}
      {places.map((p) => (
        <View key={p.restaurant} style={styles.place}>
          <Txt w="semibold" style={styles.name}>
            {p.restaurant}
          </Txt>
          <Txt style={styles.meta}>
            {p.visits} {p.visits === 1 ? 'visit' : 'visits'}
          </Txt>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 20, gap: 10 },
  meta: { fontSize: 14, color: C.muted },
  name: { fontSize: 16, color: C.ink, flexShrink: 1 },
  place: {
    flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line,
  },
});
