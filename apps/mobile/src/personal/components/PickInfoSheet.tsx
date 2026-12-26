/** About this pick: the dish, the restaurant's address, today's hours, the menu wording and its website. */

import * as Linking from 'expo-linking';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { walkNote } from '../area/nearby';
import { formatMinutes } from '../data';
import { takeoutUrl } from '../links';
import type { Candidate } from '../rank';
import { INK, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';
import type { DayKey } from '../types';
import Sheet from './Sheet';
import { Button } from './Ui';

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
          <Row label="What it is" value={c.dish.desc} />
          <Row label="Address" value={[r.address, walkNote(c.km)].filter(Boolean).join('\n')} />
          {hours && <Row label="Hours that day" value={hours} />}
          <Row label="On the menu as" value={menuWording(c.offer.names, c.dish.name)} />
          <Row label="Why this" value={c.why} />
          {site && <Button label="Restaurant website" onPress={() => Linking.openURL(site)} />}
          <Txt style={styles.note}>Dish matches are generated, and AI agents have reviewed only some; check the menu before you go.</Txt>
        </View>
      )}
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label.toLowerCase()}: ${value}`}>
      <Txt w="bold" style={styles.key}>{label}</Txt>
      <Txt style={styles.value}>{value}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  row: { gap: 2 },
  key: { fontSize: 13, color: SOFT },
  value: { fontSize: 16, lineHeight: 21, color: INK },
  note: { fontSize: 13, color: SOFT },
});
