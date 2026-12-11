/** Journal: dishes eaten (newest first) and restaurants been to, from the on-device log. */

import React, { useMemo } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import DishVisual from '../../src/personal/components/DishVisual';
import { Tag } from '../../src/personal/components/Ui';
import { journal, restaurantVisits } from '../../src/personal/events';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { C } from '../../src/personal/theme';

function dateLabel(windowKey: string): string {
  const [y, m, d] = windowKey.split('#')[0].split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function HistoryScreen() {
  const { data, events } = usePersonal();
  const entries = useMemo(() => journal(events), [events]);
  const places = useMemo(() => restaurantVisits(events), [events]);
  const newCount = entries.filter((e) => e.isNew).length;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.summary}>
          {entries.length} {entries.length === 1 ? 'dish' : 'dishes'} logged · {newCount} new to you ·{' '}
          {places.length} {places.length === 1 ? 'restaurant' : 'restaurants'}
        </Text>

        <Text style={styles.h2}>Dishes you’ve eaten</Text>
        {entries.length === 0 && <Text style={styles.empty}>Nothing yet. Press Go on a pick, then tell Nosh what you ate.</Text>}
        {entries.map((e) => {
          const dish = data.ok && e.dishId !== null ? data.data.dishes[e.dishId] : undefined;
          return (
            <View key={e.windowKey} style={styles.row}>
              <DishVisual dishId={e.dishId} name={e.dishName} country={dish?.country ?? '?'} size="small" />
              <View style={styles.rowText}>
                <Text style={styles.name}>{e.dishName}</Text>
                <Text style={styles.meta}>
                  {e.restaurant} · {dateLabel(e.windowKey)}
                </Text>
                <View style={styles.tags}>
                  {e.isNew && <Tag label="New to you" highlight />}
                  {e.enjoyed === true && <Tag label="Enjoyed" />}
                  {e.enjoyed === false && <Tag label="Not for me" />}
                  {e.outcome === 'ate_other' && <Tag label="Instead of the pick" />}
                </View>
              </View>
            </View>
          );
        })}

        <Text style={styles.h2}>Restaurants you’ve been to</Text>
        {places.length === 0 && <Text style={styles.empty}>None yet.</Text>}
        {places.map((p) => (
          <View key={p.restaurant} style={styles.placeRow}>
            <Text style={styles.name}>{p.restaurant}</Text>
            <Text style={styles.meta}>
              {p.visits} {p.visits === 1 ? 'visit' : 'visits'}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 20, gap: 10 },
  summary: { fontSize: 14, color: C.muted },
  h2: { fontSize: 20, fontWeight: '800', color: C.ink, marginTop: 14 },
  empty: { fontSize: 14, color: C.muted },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: C.ink },
  meta: { fontSize: 14, color: C.muted },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  placeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
