/** About this pick: the restaurant's address, today's hours, the menu wording and its website. */

import * as Linking from 'expo-linking';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMinutes } from '../data';
import { takeoutUrl } from '../links';
import type { Candidate } from '../rank';
import { T } from '../theme';
import type { DayKey } from '../types';
import Sheet from './Sheet';
import { TicketButton } from './TicketButton';

/** "11:00 AM–3:00 PM · 5:00 PM–10:00 PM", or null when closed all day. */
export function hoursLabel(spans: readonly (readonly [number, number])[] | undefined): string | null {
  if (!spans || spans.length === 0) return null;
  return spans.map(([a, b]) => `${formatMinutes(a)}–${formatMinutes(b)}`).join(' · ');
}

/** Menu wording other than the dish name itself, quoted, joined with "or". */
export function menuWording(names: readonly string[], dishName: string): string {
  const other = names.filter((n) => n.toLowerCase() !== dishName.toLowerCase());
  return (other.length ? other : names).map((n) => `“${n}”`).join(' or ');
}

interface Props {
  c: Candidate | null;
  day: DayKey;
  onClose: () => void;
}

export default function PickInfoSheet({ c, day, onClose }: Props) {
  const r = c?.restaurant;
  const site = takeoutUrl(r?.website);
  const hours = r ? hoursLabel(r.hours[day]) : null;
  return (
    <Sheet visible={!!c} title={r?.name ?? ''} onClose={onClose}>
      {c && r && (
        <View style={styles.body}>
          <Row label="ADDRESS" value={r.address} />
          {hours && <Row label="HOURS THAT DAY" value={hours} />}
          <Row label="ON THE MENU AS" value={menuWording(c.offer.names, c.dish.name)} />
          <Row label="WHY THIS" value={c.why} />
          {site && <TicketButton label="Restaurant website" onPress={() => Linking.openURL(site)} />}
          <Text style={styles.note}>Dish matches are generated and not yet reviewed; check the menu before you go.</Text>
        </View>
      )}
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label.toLowerCase()}: ${value}`}>
      <Text style={styles.key}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  row: { gap: 2 },
  key: { fontSize: 11, fontWeight: '700', letterSpacing: 0.9, color: T.key },
  value: { fontSize: 15, color: T.ink },
  note: { fontSize: 12, color: T.key },
});
