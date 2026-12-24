/** The towns as buttons over the drawn map: what a finger and VoiceOver use, since the drawing has neither. */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { mapCamera, mapToScreen, type Screen } from '../map/camera';
import type { Town } from '../map/roads';

interface Props {
  screen: Screen;
  /** In the order VoiceOver should read them. */
  towns: readonly Town[];
  say: (town: Town) => string;
  onSelect: (id: number | null) => void;
}

export default function TownButtons({ screen, towns, say, onSelect }: Props) {
  const camera = mapCamera(screen);
  const reach = 100 * camera.s;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => onSelect(null)} accessible={false} testID="map-blank" />
      {towns.map((t) => {
        const p = mapToScreen(screen, camera, t);
        return (
          <Pressable
            key={t.dishId}
            onPress={() => onSelect(t.dishId)}
            style={[styles.town, { left: p.x - reach, top: p.y - reach, width: reach * 2, height: reach * 2 + 20 }]}
            accessibilityRole="button"
            accessibilityLabel={`${t.name}, ${say(t)}`}
            testID={`town-${t.dishId}`}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({ town: { position: 'absolute' } });
