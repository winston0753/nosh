/** A search field: a magnifier and what is typed, on a sand-colored pill. */

import React from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Magnifier } from '../home/icons';
import { INK, MAX_TEXT_SCALE, SOFT } from '../taste/theme';
import { useFace } from '../taste/Txt';

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  /** What VoiceOver calls it. */
  label: string;
  autoFocus?: boolean;
  testID: string;
}

export default function SearchField({ value, onChangeText, placeholder, label, autoFocus, testID }: Props) {
  const face = useFace('semibold');
  return (
    <View style={styles.field}>
      <Magnifier color={INK} size={20} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        autoFocus={autoFocus}
        autoCorrect={false}
        placeholder={placeholder}
        placeholderTextColor={SOFT}
        style={[styles.input, face]}
        maxFontSizeMultiplier={MAX_TEXT_SCALE}
        clearButtonMode="while-editing"
        returnKeyType="search"
        accessibilityLabel={label}
        testID={testID}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { height: 50, borderRadius: 25, backgroundColor: '#f1e6d4', flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 15 },
  input: { flex: 1, height: 50, fontSize: 17, color: INK },
});
