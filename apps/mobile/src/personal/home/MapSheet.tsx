/** The Map tab's sheet: how much of today's map is yours, or the town just tapped. */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { countryAdjective, flagEmoji } from '../countries';
import type { Town } from '../map/roads';
import { titleSize, TRACKING } from '../taste/copy';
import { INK, MAX_TEXT_SCALE, ORANGE, REGION_FILL, SHEET, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';
import type { PilotData } from '../types';
import DishCut from './DishCut';
import { Cross } from './icons';
import PillButton from './PillButton';
import { SIDE } from './TodaySheet';

/** Without the home indicator's space.  Fixed, so the map behind it never shifts. */
export const MAP_SHEET = 164;

interface Props {
  data: PilotData;
  /** Null for a moment after opening, while the day's map is worked out. */
  towns: readonly Town[] | null;
  picks: number;
  /** While the pick is face down, the map must not give it away. */
  hidePicks: boolean;
  selected: Town | null;
  /** The town is the pick Today shows now. */
  isOnToday: boolean;
  width: number;
  onClose: () => void;
  onToday: () => void;
}

/** "1 of these 13 is yours" */
export function scoreLine(yours: number, all: number): string {
  if (yours === 0) return `${all} dishes to discover`;
  return `${yours} of these ${all} ${yours === 1 ? 'is' : 'are'} yours`;
}

export default function MapSheet({ data, towns, picks, hidePicks, selected, isOnToday, width, onClose, onToday }: Props) {
  const room = width - 2 * SIDE;
  if (!towns) return <View style={styles.box} />;

  if (selected) {
    const dish = data.dishes[selected.dishId];
    const flag = flagEmoji(selected.country);
    const pick = !hidePicks && selected.pick >= 0;
    const state = selected.loved ? 'You enjoy this one' : selected.tried ? 'You’ve tried this' : 'New to you';
    const nameRoom = room - 72 - 14 - 34;
    const { size } = titleSize(selected.name, nameRoom, flag ? 1 : 0);
    const big = Math.min(27, size);
    return (
      <View style={styles.box} testID="town-card">
        <View style={styles.town}>
          <DishCut dishId={selected.dishId} label={selected.name} size={72} shadow={REGION_FILL[selected.region].pool} />
          <View style={styles.townText}>
            <Txt w="display" numberOfLines={2} allowFontScaling={false} accessibilityRole="header"
              style={{ fontSize: big, lineHeight: big * 1.1, letterSpacing: big * TRACKING, color: INK, paddingRight: 28 }}>
              {selected.name}
              {flag ? <Txt allowFontScaling={false} style={{ fontSize: big * 0.7 }}>{`\u00a0${flag}`}</Txt> : null}
            </Txt>
            <Txt w="semibold" numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.state}>
              {`${pick ? 'Today’s pick' : state} · ${countryAdjective(selected.country) ?? selected.country}`}
            </Txt>
            {!(pick && isOnToday) && (
              <Txt numberOfLines={big > 24 ? 3 : 2} maxFontSizeMultiplier={1} style={styles.note}>
                {dish?.desc}
              </Txt>
            )}
          </View>
        </View>
        {pick && isOnToday && <PillButton label="See it on Today" ink={INK} height={44} size={15} style={styles.jump} onPress={onToday} testID="see-today" />}
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Back to the whole map" testID="close-town">
          <Cross color={SOFT} />
        </Pressable>
      </View>
    );
  }

  const yours = towns.filter((t) => t.tried);
  const left = towns.length - yours.length;
  const countries = new Set(yours.map((t) => t.country)).size;
  return (
    <View style={styles.box}>
      <Txt w="display" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={styles.score} accessibilityRole="header" testID="map-score">
        {scoreLine(yours.length, towns.length)}
      </Txt>
      <Txt numberOfLines={1} maxFontSizeMultiplier={1.05} style={styles.line}>
        {left === 0 ? 'All of them in color. The map changes every day.' : `${left} still in pencil. The map changes every day.`}
      </Txt>
      <View style={styles.tiles}>
        <Tile n={picks} label={picks === 1 ? 'today’s pick' : 'today’s picks'} kind="picks" />
        <Tile n={countries} label={countries === 1 ? 'country' : 'countries'} kind="countries" />
        <Tile n={left} label="not yet" kind="left" />
      </View>
    </View>
  );
}

function Tile({ n, label, kind }: { n: number; label: string; kind: 'picks' | 'countries' | 'left' }) {
  return (
    <View style={[styles.tile, styles[kind]]} accessible accessibilityLabel={`${n} ${label}`}>
      {kind === 'picks' && <View style={styles.orange} />}
      <Txt w="display" allowFontScaling={false} style={[styles.number, kind === 'picks' && styles.white]}>
        {n}
      </Txt>
      <Txt w="semibold" numberOfLines={1} allowFontScaling={false} style={styles.label}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: MAP_SHEET, paddingTop: 14, paddingHorizontal: SIDE },
  score: { fontSize: 30, lineHeight: 34, letterSpacing: 30 * TRACKING, color: INK },
  line: { fontSize: 14.5, lineHeight: 20, color: SOFT, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 12, marginHorizontal: -4 },
  tile: { flex: 1, height: 62, borderRadius: 18, paddingHorizontal: 12, justifyContent: 'center' },
  picks: { borderWidth: 2.5, borderColor: ORANGE, backgroundColor: SHEET, overflow: 'hidden', paddingHorizontal: 9.5 },
  countries: { backgroundColor: REGION_FILL.Broth.fill },
  left: { borderWidth: 2, borderStyle: 'dashed', borderColor: SOFT },
  number: { fontSize: 28, lineHeight: 30, color: INK },
  // Orange under the big white number only; the small words sit on cream.
  orange: { position: 'absolute', left: 0, right: 0, top: 0, height: 34, backgroundColor: ORANGE },
  white: { color: '#ffffff' },
  label: { fontSize: 13, color: INK },
  town: { flexDirection: 'row', gap: 14 },
  townText: { flex: 1, gap: 2 },
  state: { fontSize: 14, color: INK },
  note: { fontSize: 14, lineHeight: 18, color: SOFT },
  jump: { marginTop: 10 },
  close: { position: 'absolute', right: 8, top: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
