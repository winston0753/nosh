/** Where lunch is: the phone's location, or an area picked by hand.  Lists only areas that have dishes. */

import * as Linking from 'expo-linking';
import React, { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import SearchField from '../components/SearchField';
import Sheet from '../components/Sheet';
import { Check } from '../home/icons';
import { usePersonal } from '../PersonalProvider';
import { INK, ORANGE, RULE, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';
import { searchAreas, type Area, type AreaHit } from './areas';
import { findArea, type Found } from './phone';

/** Says why the phone's location could not be used; nothing when it could, or when the answer came too late. */
export function explain(found: Found | null) {
  if (found?.kind === 'rough') {
    Alert.alert('Nosh only sees roughly where you are', 'Turn on Precise Location for Nosh in iOS Settings, or pick your area here.');
  } else if (found?.kind === 'unknown') {
    Alert.alert('Could not find where you are', 'Try again in a moment, or pick your area here.');
  } else if (found?.kind === 'denied') locationOffAlert();
}

function locationOffAlert() {
  Alert.alert('Location is off for Nosh', 'You can allow it in iOS Settings, or pick your area here.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => Linking.openSettings().catch(() => undefined) },
  ]);
}

/** With more areas than this, the list has a search field and the area in use on top. */
const FEW = 12;

interface PickerProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  areas: readonly Area[];
  selected: string;
  disabled: boolean;
  onPick: (a: Area) => void;
  /** Above the list, while nothing is typed. */
  children?: ReactNode;
}

/** The areas in a sheet, to pick one by hand. */
export function AreaPicker({ visible, title, onClose, children, ...list }: PickerProps) {
  const many = list.areas.length > FEW;
  return (
    <Sheet visible={visible} title={title} onClose={onClose} tall={many}>
      {many ? (
        <Searchable {...list}>{children}</Searchable>
      ) : (
        <>
          {children}
          <AreaRows hits={searchAreas(list.areas, '')} {...list} />
          <Txt style={styles.hint}>{MORE}</Txt>
        </>
      )}
    </Sheet>
  );
}

const MORE = 'Other Bay Area towns are listed once Nosh has dishes there.';
type ListProps = Pick<PickerProps, 'areas' | 'selected' | 'disabled' | 'onPick' | 'children'>;

/** The field stays in place while the list scrolls under it.  Closing the sheet forgets what was typed. */
function Searchable({ children, ...list }: ListProps) {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const hits = searchAreas(list.areas, q);
  const mine = q ? [] : hits.filter((h) => h.area.id === list.selected);
  return (
    <>
      <SearchField value={query} onChangeText={setQuery} placeholder="City or neighborhood" label="Find an area" testID="area-search" />
      {/* A new list for each search, so that it starts at its top.  "handled": the first tap on a row picks it, also with the keyboard up. */}
      <ScrollView key={q} style={styles.scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {!q && children}
        {mine.length > 0 && <AreaRows hits={mine} heading="Your area" {...list} />}
        <AreaRows hits={hits.filter((h) => !mine.includes(h))} {...list} />
        {hits.length === 0 && (
          <Txt style={styles.none} testID="area-none">
            No area with that name yet.
          </Txt>
        )}
        <Txt style={styles.hint}>{MORE}</Txt>
      </ScrollView>
    </>
  );
}

/** Areas under their county, or all under `heading`, with a tick on the one in use. */
function AreaRows({ hits, heading, selected, disabled, onPick }: { hits: readonly AreaHit[]; heading?: string } & Omit<ListProps, 'areas' | 'children'>) {
  const groups = [...new Set(hits.map((h) => heading ?? h.area.group))];
  return groups.map((g) => (
    <View key={g}>
      <Txt w="semibold" style={styles.group} accessibilityRole="header">
        {g}
      </Txt>
      {hits
        .filter((h) => heading !== undefined || h.area.group === g)
        .map(({ area: a, city }) => {
          const on = a.id === selected;
          return (
            <Pressable key={a.id} onPress={() => onPick(a)} disabled={disabled} style={styles.row} accessibilityRole="button"
              accessibilityLabel={city ? `${a.name}, ${city}` : a.name} accessibilityState={{ selected: on }} testID={`area-${a.id}`}>
              <View style={styles.names}>
                <Txt w={on ? 'bold' : 'medium'} style={styles.name}>
                  {a.name}
                </Txt>
                {city !== null && <Txt style={styles.hint}>{city}</Txt>}
              </View>
              {on && <Check color={ORANGE} size={18} weight={3} />}
            </Pressable>
          );
        })}
    </View>
  ));
}

export default function AreaSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { settings, area, readyAreas, elsewhere, locationOff, locateArea, setArea, stopFollowing } = usePersonal();
  const [busy, setBusy] = useState(false);
  const follow = settings.area.follow && !locationOff;

  const guarded = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch {
      Alert.alert('Could not save', 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const turn = (on: boolean) =>
    guarded(async () => {
      if (!on) return stopFollowing();
      explain(await locateArea((areas, places) => findArea(areas, places, true)));
    });

  return (
    <AreaPicker
      visible={visible}
      title="Where you eat lunch"
      onClose={onClose}
      areas={readyAreas}
      selected={area.id}
      disabled={busy}
      onPick={(a) =>
        guarded(async () => {
          await setArea(a.id);
          onClose();
        })
      }
    >
      <View style={styles.between}>
        <View style={styles.grow}>
          <Txt w="bold" style={styles.name}>
            {busy && !follow ? 'Finding your area…' : 'Use my location'}
          </Txt>
          <Txt style={styles.hint}>Only while Nosh is open. Your phone works out the area and how far the walk is. Your position never leaves the phone, and only the area’s name is kept.</Txt>
        </View>
        <Switch value={follow} disabled={busy} onValueChange={turn} trackColor={{ true: ORANGE }} accessibilityLabel="Use my location" testID="area-follow" />
      </View>
      {elsewhere !== null && (
        <Txt style={styles.hint} testID="area-elsewhere">
          {`No dishes ${elsewhere} yet, so picks come from ${area.name}.`}
        </Txt>
      )}
    </AreaPicker>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14 },
  grow: { flex: 1, gap: 2 },
  group: { fontSize: 13.5, color: SOFT, marginTop: 8 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: RULE },
  names: { flexShrink: 1, paddingVertical: 6 },
  none: { fontSize: 16.5, lineHeight: 21, color: INK, marginTop: 8 },
  scroll: { flex: 1 },
  list: { gap: 10, paddingBottom: 10 },
  name: { fontSize: 16.5, lineHeight: 21, color: INK, flexShrink: 1 },
  hint: { fontSize: 13.5, lineHeight: 18, color: SOFT },
});
