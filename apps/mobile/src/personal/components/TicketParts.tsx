/** Shared pieces of the Today ticket: header, picture, dish name, perforation and fields. */

import React, { type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSerif } from '../fonts';
import { T } from '../theme';
import DishVisual from './DishVisual';

export function TicketHeader({ left, right }: { left: string; right?: string }) {
  return (
    <View style={styles.header}>
      <Text style={styles.key}>{left}</Text>
      {!!right && <Text style={styles.key}>{right}</Text>}
    </View>
  );
}

/** The dish picture on its own paper colour, as large as the leftover height allows. */
export function TicketPicture(props: { dishId: number; name: string; country: string; role?: string }) {
  return (
    <View style={styles.picture}>
      <DishVisual dishId={props.dishId} name={props.name} country={props.country} role={props.role} size="fill" />
    </View>
  );
}

export function DishName({ name }: { name: string }) {
  const serif = useSerif();
  const { width } = useWindowDimensions();
  const size = width >= 420 ? 34 : name.length > 14 ? 26 : 30;
  return (
    <Text
      style={[styles.name, { fontSize: size, lineHeight: Math.round(size * 1.12) }, serif ? { fontFamily: serif } : styles.nameFallback]}
      numberOfLines={2}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      accessibilityRole="header"
    >
      {name}
    </Text>
  );
}

/** Dashed tear line with two half-circle notches in the ground colour. */
export function Perforation({ roundedBottom }: { roundedBottom?: boolean }) {
  return (
    <View style={[styles.perf, roundedBottom && styles.perfRounded]} accessible={false}>
      <View style={[styles.notch, styles.notchLeft]} />
      <View style={[styles.notch, styles.notchRight]} />
      {/* iOS only dashes a border drawn on all sides: clip a dashed box to its top edge. */}
      <View style={styles.dashClip}>
        <View style={styles.dashBox} />
      </View>
    </View>
  );
}

export interface FieldSpec {
  label: string;
  value: string;
  onPress?: () => void;
  hint?: string;
  testID?: string;
}

/** A 2x2 grid of small labelled values. */
export function FieldGrid({ fields }: { fields: FieldSpec[] }) {
  const rows: FieldSpec[][] = [];
  for (let i = 0; i < fields.length; i += 2) rows.push(fields.slice(i, i + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row, i) => (
        <View key={i} style={styles.gridRow}>
          {row.map((f) => (
            <Field key={f.label} f={f} />
          ))}
        </View>
      ))}
    </View>
  );
}

function Field({ f }: { f: FieldSpec }) {
  const body: ReactNode = (
    <>
      <Text style={styles.key}>{f.label}</Text>
      <Text style={[styles.value, f.onPress && styles.valueLink]} numberOfLines={1}>
        {f.value}
      </Text>
    </>
  );
  if (!f.onPress) {
    return (
      <View style={styles.field} accessible accessibilityLabel={`${f.label.toLowerCase()}: ${f.value}`}>
        {body}
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={styles.field}
      onPress={f.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${f.label.toLowerCase()}: ${f.value}`}
      accessibilityHint={f.hint}
      testID={f.testID}
    >
      {body}
    </TouchableOpacity>
  );
}

export const ticketStyles = StyleSheet.create({
  /** Cream body of a ticket; the parent decides the bottom corners. */
  body: {
    flex: 1,
    minHeight: 0,
    backgroundColor: T.cream,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 8,
  },
  bodyRounded: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18, paddingBottom: 16 },
  key: { fontSize: 11, fontWeight: '700', letterSpacing: 0.9, color: T.key },
  text: { fontSize: 14, lineHeight: 19, color: T.body },
  strong: { fontWeight: '700', color: T.ink },
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between' },
  key: ticketStyles.key,
  picture: {
    flex: 1,
    minHeight: 0,
    backgroundColor: T.paper,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'stretch',
  },
  name: { color: T.ink, flexShrink: 0 },
  nameFallback: { fontWeight: '700' },
  perf: { height: 22, backgroundColor: T.cream, flexShrink: 0 },
  perfRounded: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  notch: { position: 'absolute', top: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: T.ground },
  notchLeft: { left: -11 },
  notchRight: { right: -11 },
  dashClip: { position: 'absolute', left: 18, right: 18, top: 10, height: 2, overflow: 'hidden' },
  dashBox: { height: 8, borderWidth: 2, borderStyle: 'dashed', borderColor: T.perf, borderRadius: 1 },
  grid: { gap: 8, paddingTop: 2, flexShrink: 0 },
  gridRow: { flexDirection: 'row', gap: 16 },
  field: { flex: 1, minWidth: 0, gap: 2 },
  value: { fontSize: 15, fontWeight: '600', color: T.ink },
  valueLink: { textDecorationLine: 'underline', textDecorationColor: T.border },
});
