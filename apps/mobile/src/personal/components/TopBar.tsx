/**
 * Today's top bar: the lunch time (tap to choose another slot, until Go) on
 * the left; Journal and Settings on the right.
 */

import { router } from 'expo-router';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatMinutes } from '../data';
import { lunchSlots } from '../mealWindow';
import { T } from '../theme';
import { BookIcon, ChevronDown, GearIcon } from './Icons';

interface Props {
  isToday: boolean;
  minute: number;
  /** First time offered in the list: times already past are left out. */
  earliest: number;
  /** False after Go (the time is fixed) and while the Go undo runs. */
  canChangeTime: boolean;
  onChangeTime: (minute: number) => void;
}

export function lunchLabel(isToday: boolean, minute: number): string {
  return `Lunch · ${isToday ? 'Today' : 'Tomorrow'}, ${formatMinutes(minute)}`;
}

export default function TopBar({ isToday, minute, earliest, canChangeTime, onChangeTime }: Props) {
  const [open, setOpen] = useState(false);
  const label = lunchLabel(isToday, minute);
  return (
    <View style={styles.bar}>
      {canChangeTime ? (
        <TouchableOpacity
          onPress={() => setOpen(true)}
          style={styles.time}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Choose another lunch time"
          testID="lunch-time"
        >
          <Text style={styles.timeText} numberOfLines={1}>
            {label}
          </Text>
          <ChevronDown color={T.onGround} />
        </TouchableOpacity>
      ) : (
        <View style={styles.time}>
          <Text style={styles.timeText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
      <View style={styles.icons}>
        <TouchableOpacity
          onPress={() => router.push('/personal/history')}
          style={styles.icon}
          accessibilityRole="button"
          accessibilityLabel="Journal"
        >
          <BookIcon color={T.onGround} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => router.push('/personal/settings')}
          style={styles.icon}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <GearIcon color={T.onGround} background={T.ground} />
        </TouchableOpacity>
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.scrim} onPress={() => setOpen(false)} accessibilityLabel="Close" accessibilityRole="button">
          <Pressable style={styles.sheet} onPress={() => undefined} accessible={false}>
            <Text style={styles.sheetTitle} accessibilityRole="header">
              Lunch {isToday ? 'today' : 'tomorrow'} at
            </Text>
            <View style={styles.grid}>
              {lunchSlots(earliest).map((m) => {
                const on = m === minute;
                return (
                  <TouchableOpacity
                    key={m}
                    onPress={() => {
                      onChangeTime(m);
                      setOpen(false);
                    }}
                    style={[styles.slot, on && styles.slotOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.slotText, on && styles.slotTextOn]}>{formatMinutes(m)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 22,
    paddingRight: 12,
  },
  time: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, flexShrink: 1 },
  timeText: { fontSize: 16, fontWeight: '600', color: T.onGround, flexShrink: 1 },
  icons: { flexDirection: 'row' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: T.cream,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 20,
    paddingBottom: 36,
    gap: 14,
  },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: T.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: {
    width: '31%',
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: T.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotOn: { backgroundColor: T.ink, borderColor: T.ink },
  slotText: { fontSize: 15, fontWeight: '600', color: T.ink },
  slotTextOn: { color: T.cream },
});
