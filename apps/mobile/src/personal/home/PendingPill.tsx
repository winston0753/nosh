/** An earlier lunch still without its answer: one line under the tabs. */

import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { lunchDay } from '../afterLunch/logic';
import { dishCut } from '../dishCuts';
import type { MealSession } from '../events';
import { midSentence } from '../taste/copy';
import { MAX_TEXT_SCALE, INK, ORANGE, SHEET } from '../taste/theme';
import Txt from '../taste/Txt';
import { Chevron } from './icons';

export const PENDING_HEIGHT = 48;
const BOWL = require('../../../assets/taste/bowl.png');

/** `today` is the calendar date, "2026-12-24". */
export default function PendingPill({ session, today, onPress }: { session: MealSession; today: string; onPress: () => void }) {
  const { go, confirm } = session;
  const name = confirm?.dishName ?? go?.dishName;
  const dish = name ? midSentence(name) : 'your pick';
  const id = confirm ? confirm.dishId : (go?.dishId ?? null);
  // Eaten but not rated only when the day ended with that question open.
  const ask = confirm ? 'did you enjoy the' : 'did you eat the';
  const day = lunchDay(session.windowKey, today);
  return (
    <Pressable
      style={styles.pill}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${day}: ${ask} ${dish}?`}
      testID="pending-banner"
    >
      <View style={styles.picture}>
        <Image source={(id !== null && dishCut(id)) || BOWL} style={styles.image} />
      </View>
      <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.text}>
        {`${day}: ${ask} `}
        <Txt w="bold">{`${dish}?`}</Txt>
      </Txt>
      <Chevron way="right" color={INK} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: PENDING_HEIGHT, borderRadius: PENDING_HEIGHT / 2, borderWidth: 2, borderColor: ORANGE, backgroundColor: SHEET,
    flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 3, paddingRight: 16, maxWidth: '100%',
  },
  picture: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  image: { width: 38, height: 38 },
  text: { fontSize: 14.5, color: INK, flexShrink: 1 },
});
