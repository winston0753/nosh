/** The You tab: what you have eaten so far, then every setting. */

import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { tally } from '../afterLunch/logic';
import { Button } from '../components/Ui';
import { journal, restaurantVisits } from '../events';
import { usePersonal } from '../PersonalProvider';
import { useAccount } from '../source';
import { JOURNAL_WORDS } from '../../server/AccountSettings';
import { MAX_TEXT_SCALE, REGION_KEY } from '../taste/theme';
import Txt from '../taste/Txt';
import { JournalRows, SettingsContent } from './YouContent';

const LOOK = REGION_KEY.Broth;
/** Journal rows before "See all". */
const RECENT = 3;

export default function YouSheet({ bottom, previewed }: { bottom: number; previewed: boolean }) {
  const { data, events, settings } = usePersonal();
  const account = useAccount();
  const entries = useMemo(() => journal(events), [events]);
  const places = useMemo(() => restaurantVisits(events), [events]);
  const { dishes, countries } = useMemo(
    () => (data.ok ? tally(data.data, events, settings.seeds) : { dishes: 0, countries: 0 }),
    [data, events, settings.seeds],
  );
  const empty = entries.length === 0;
  /** An answer still on this phone can be there before the account's lunches are (D078): one row, and nothing to count. */
  const notThere = account && account.journal !== 'ready' ? account.journal : null;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    <View style={styles.fill}>
      <View style={styles.head}>
        <Txt w="display" allowFontScaling={false} style={styles.title} accessibilityRole="header" testID="you-title">
          {notThere === 'missing' ? 'No connection to your lunches' : notThere === 'loading' ? 'One moment' : empty ? 'No lunches yet' : count(entries.length, 'lunch so far', 'lunches so far')}
        </Txt>
        <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.sub} testID="you-counts">
          {notThere
            ? JOURNAL_WORDS[notThere]
            : empty
              ? 'Slide to go on a pick, then tell Nosh what you ate. It shows up here.'
              : `${count(dishes, 'dish tried', 'dishes tried')} · ${count(countries, 'country', 'countries')} · ${count(places.length, 'restaurant', 'restaurants')}`}
        </Txt>
      </View>
      {/* "handled": this list also gets the first tap in a sheet opened from it, and would only close the keyboard with it. */}
      <ScrollView style={styles.fill} contentContainerStyle={[styles.scroll, { paddingBottom: bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <JournalRows entries={entries.slice(0, RECENT)} />
        {account && notThere === 'missing' && <Button label="Try again" onPress={account.retry} testID="journal-again" />}
        {(!empty || !!account?.phoneJournal.length) && <Button label="See the whole journal" onPress={() => router.push('/personal/history')} testID="see-journal" />}
        <SettingsContent previewed={previewed} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: { backgroundColor: LOOK.flood, paddingTop: 18, paddingHorizontal: 22, paddingBottom: 16, gap: 6 },
  title: { fontSize: 40, lineHeight: 43, letterSpacing: -1.4, color: LOOK.on },
  sub: { fontSize: 15, lineHeight: 21, color: LOOK.on },
  scroll: { paddingHorizontal: 22, paddingTop: 12, gap: 10 },
});
