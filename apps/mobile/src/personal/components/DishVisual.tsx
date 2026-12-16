/**
 * Picture for a dish. When a bundled pen-and-watercolor picture exists for
 * `dishId` (assets/dishes/, mapped in ../dishImages.ts), it is shown: full
 * width and tall for size 'large', a 44x44 thumbnail for 'small', and for
 * 'fill' as large as the parent allows without cropping (contain).
 *
 * Otherwise it falls back to a placeholder: a colored card from the dish's
 * home country (flag emoji, or initials when the country is not mapped) and
 * its role.
 */

import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { countryColor, countryInitials, flagEmoji } from '../countries';
import { dishImage } from '../dishImages';

export interface DishVisualProps {
  dishId?: number | null;
  name: string;
  country: string;
  role?: string;
  size?: 'large' | 'small' | 'fill';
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

export default function DishVisual({ dishId, name, country, role, size = 'large' }: DishVisualProps) {
  const small = size === 'small';
  const fill = size === 'fill';
  const label = `${name}, from ${country}`;
  const source = dishImage(dishId);
  if (source) {
    return (
      <Image
        source={source}
        resizeMode={fill ? 'contain' : 'cover'}
        style={fill ? styles.pictureFill : [styles.picture, small && styles.pictureSmall]}
        accessibilityRole="image"
        accessibilityLabel={label}
        testID="dish-visual"
      />
    );
  }
  const m = dishVisualModel(country, role);
  return (
    <View
      style={[styles.card, small && styles.cardSmall, fill && styles.cardFill, { backgroundColor: m.color }]}
      accessibilityRole="image"
      accessibilityLabel={label}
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
  picture: { width: '100%', height: 320, borderRadius: 20, backgroundColor: '#fbf7f0' },
  pictureSmall: { width: 44, height: 44, borderRadius: 12 },
  pictureFill: { flex: 1, width: '100%', minHeight: 0 },
  cardFill: { flex: 1, height: undefined, minHeight: 0, alignSelf: 'stretch' },
  flag: { fontSize: 64 },
  initials: { fontSize: 52, fontWeight: '800', color: '#fff', letterSpacing: 1 },
  glyphSmall: { fontSize: 22 },
  caption: { color: '#fff', fontSize: 14, fontWeight: '600', opacity: 0.95 },
});
