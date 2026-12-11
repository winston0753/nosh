/**
 * Placeholder picture for a dish: a colored card from the dish's home country
 * (flag emoji, or initials when the country is not mapped) and its role.
 *
 * Deliberately simple and self-contained.  To drop in real illustrations
 * later, keep these props and replace the body (for example, look up an image
 * by `dishId` and fall back to this card).
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { countryColor, countryInitials, flagEmoji } from '../countries';

export interface DishVisualProps {
  dishId?: number | null;
  name: string;
  country: string;
  role?: string;
  size?: 'large' | 'small';
}

export function dishVisualModel(country: string, role?: string) {
  const flag = flagEmoji(country);
  return {
    color: countryColor(country),
    glyph: flag ?? countryInitials(country),
    isFlag: flag !== null,
    caption: [country, role].filter(Boolean).join(' · '),
  };
}

export default function DishVisual({ name, country, role, size = 'large' }: DishVisualProps) {
  const m = dishVisualModel(country, role);
  const small = size === 'small';
  return (
    <View
      style={[styles.card, small && styles.cardSmall, { backgroundColor: m.color }]}
      accessibilityRole="image"
      accessibilityLabel={`${name}, from ${country}`}
      testID="dish-visual"
    >
      <Text style={[m.isFlag ? styles.flag : styles.initials, small && styles.glyphSmall]}>
        {m.glyph}
      </Text>
      {!small && <Text style={styles.caption}>{m.caption}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    height: 150,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cardSmall: { height: 44, width: 44, borderRadius: 12 },
  flag: { fontSize: 64 },
  initials: { fontSize: 52, fontWeight: '800', color: '#fff', letterSpacing: 1 },
  glyphSmall: { fontSize: 22 },
  caption: { color: '#fff', fontSize: 14, fontWeight: '600', opacity: 0.95 },
});
