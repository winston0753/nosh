/** The lunch time grid: 11:00 to 2:30, without times already past. */

import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Sheet from '../components/Sheet';
import { formatMinutes } from '../data';
import { lunchSlots } from '../mealWindow';
import { CREAM, INK } from '../taste/theme';
import Txt from '../taste/Txt';

interface Props {
  visible: boolean;
  isToday: boolean;
  minute: number;
  earliest: number;
  /** Instead of today's or tomorrow's lunch. */
  title?: string;
  onClose: () => void;
  onChange: (minute: number) => void;
}

export default function LunchTimeSheet({ visible, isToday, minute, earliest, title, onClose, onChange }: Props) {
  return (
    <Sheet visible={visible} title={title ?? `Lunch ${isToday ? 'today' : 'tomorrow'} at`} onClose={onClose}>
      <View style={styles.grid}>
        {lunchSlots(earliest).map((m) => {
          const on = m === minute;
          return (
            <TouchableOpacity
              key={m}
              onPress={() => {
                onChange(m);
                onClose();
              }}
              style={[styles.slot, on && styles.on]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              testID={`slot-${m}`}
            >
              <Txt w="semibold" style={[styles.text, on && styles.textOn]}>
                {formatMinutes(m)}
              </Txt>
            </TouchableOpacity>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: {
    width: '31%', flexGrow: 1, minHeight: 46, borderRadius: 23, borderWidth: 1.5, borderColor: INK, alignItems: 'center',
    justifyContent: 'center',
  },
  on: { backgroundColor: INK },
  text: { fontSize: 15, color: INK },
  textOn: { color: CREAM },
});
