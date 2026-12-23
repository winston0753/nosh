/** A plain bottom sheet: a cream panel over a dimmed screen; tap outside to close. */

import React, { type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { INK, SHEET, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';

interface Props {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export default function Sheet({ visible, title, onClose, children }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.head}>
            <Txt w="display" style={styles.title} accessibilityRole="header" numberOfLines={2}>
              {title}
            </Txt>
            <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <Txt w="semibold" style={styles.closeText}>Close</Txt>
            </TouchableOpacity>
          </View>
          {/* Large text: the sheet grows, then scrolls. */}
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: SHEET,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 20,
    paddingBottom: 40,
    gap: 10,
    maxHeight: '88%',
  },
  scroll: { flexGrow: 0 },
  content: { gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 24, lineHeight: 27, letterSpacing: -0.5, color: INK, flexShrink: 1 },
  close: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  closeText: { fontSize: 15, color: SOFT },
});
