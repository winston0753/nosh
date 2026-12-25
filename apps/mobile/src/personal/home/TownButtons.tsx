/** The towns as buttons over the drawn map: what a finger and VoiceOver use, since the drawing has neither. */

import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Screen } from '../map/camera';
import type { NamePlaces, Rect } from '../map/labels';
import type { Town } from '../map/roads';
import { townTargets } from '../map/targets';

interface Props {
  screen: Screen;
  /** In the order VoiceOver should read them. */
  towns: readonly Town[];
  /** Where the map drew the names; null until it has. */
  names: NamePlaces | null;
  say: (town: Town) => string;
  onSelect: (id: number | null) => void;
}

const at = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });

export default function TownButtons({ screen, towns, names, say, onSelect }: Props) {
  const targets = useMemo(() => townTargets(screen, towns, names), [screen, towns, names]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => onSelect(null)} accessible={false} testID="map-blank" />
      {targets.map(({ town: t, bowl }) => (
        <Pressable
          key={t.dishId}
          onPress={() => onSelect(t.dishId)}
          style={[styles.town, at(bowl)]}
          accessibilityRole="button"
          accessibilityLabel={`${t.name}, ${say(t)}`}
          testID={`town-${t.dishId}`}
        />
      ))}
      {/* Over the bowls, whose square corners can reach a neighbor's name.  VoiceOver has the bowl already. */}
      {targets.map(({ town: t, name }) => name && (
        <Pressable key={t.dishId} onPress={() => onSelect(t.dishId)} style={[styles.town, at(name)]} accessible={false} testID={`town-name-${t.dishId}`} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ town: { position: 'absolute' } });
