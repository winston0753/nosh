/** Journal: dishes eaten (newest first) and restaurants been to, from the on-device log. */

import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { journal, restaurantVisits } from '../../src/personal/events';
import { Heading } from '../../src/personal/components/Ui';
import { JournalRows } from '../../src/personal/home/YouContent';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { useAccount } from '../../src/personal/source';
import Txt from '../../src/personal/taste/Txt';
import { JOURNAL_WORDS } from '../../src/server/AccountSettings';
import { C } from '../../src/personal/theme';

export default function HistoryScreen() {
  const { events } = usePersonal();
  const account = useAccount();
  const entries = useMemo(() => journal(events), [events]);
  const places = useMemo(() => restaurantVisits(events), [events]);
  /** The account's lunches are not there, so what is listed is not all of them (D078). */
  const words = account && JOURNAL_WORDS[account.journal];
  const newCount = entries.filter((e) => e.isNew).length;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll} contentInsetAdjustmentBehavior="automatic">
      {(entries.length === 0 || !words) && (
        <Txt style={styles.meta}>
          {entries.length} {entries.length === 1 ? 'dish' : 'dishes'} logged · {newCount} new to you · {places.length}{' '}
          {places.length === 1 ? 'restaurant' : 'restaurants'}
        </Txt>
      )}
      <Heading>Dishes you’ve eaten</Heading>
      {(entries.length === 0 || words) && (
        <Txt style={styles.meta}>{words ?? 'Nothing yet. Slide to go on a pick, then tell Nosh what you ate.'}</Txt>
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
      {account && account.phoneJournal.length > 0 && (
        <>
          <Heading>From before your account</Heading>
          <Txt style={styles.meta}>These lunches are only on this phone.</Txt>
          <JournalRows entries={account.phoneJournal} />
        </>
      )}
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
