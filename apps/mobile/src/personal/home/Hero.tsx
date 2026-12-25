/**
 * One of today's picks, big, in the middle of Today.  A normal image, not part
 * of the Skia map, so it shows even if the map never loads.  It rides on the
 * map's camera, which makes it seem to grow out of its town.
 */

import React, { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { mapToScreen, PAINTING, share, tabAmount, type Screen } from '../map/camera';
import type { DeckStop, MapMotion } from '../map/MapCanvas';
import type { RegionKey } from '../taste/theme';
import { dishCut } from '../dishCuts';
import { RULE, SHEET, SOFT } from '../taste/theme';
import Txt from '../taste/Txt';
import DishCut from './DishCut';
import Sticker from './Sticker';

const PIN = require('../../../assets/taste/pin.png');

interface Props {
  screen: Screen;
  motion: MapMotion;
  index: number;
  stop: DeckStop;
  name: string;
  look: RegionKey;
  sticker: string | null;
  /** Go: the Nosh pin lands on the dish. */
  pinned: boolean;
  /** Not today: the painting steps back. */
  faded: boolean;
  /** Face down: a blank card stands in for the painting. */
  covered: boolean;
}

/** The size everything here is laid out at; the camera scales it. */
const BASE = 346;

export default function Hero({ screen, motion, index, stop, name, look, sticker, pinned, faded, covered }: Props) {
  const { camera, tab, hop, from, to } = motion;
  const { x, y } = stop;
  const style = useAnimatedStyle(() => {
    const c = camera.get();
    const p = mapToScreen(screen, c, { x, y });
    const amount = tabAmount(tab.get(), 1) * share(index, from.get(), to.get(), hop.get());
    return {
      opacity: Math.min(1, Math.max(0, (amount - 0.3) / 0.4)),
      transform: [{ translateX: p.x - BASE / 2 }, { translateY: p.y - BASE / 2 }, { scale: (c.s * PAINTING) / BASE }],
    };
  });
  // Turning the card over: the painting grows the last bit into place.  It is
  // never smaller than this, so it shows even if the animation does not run.
  const plain = useReducedMotion();
  const grown = useSharedValue(covered && !plain ? 0.82 : 1);
  useEffect(() => {
    if (!covered) grown.set(withTiming(1, { duration: 320 }));
  }, [covered, grown]);
  const grow = useAnimatedStyle(() => ({ transform: [{ scale: covered ? 1 : grown.get() }] }));

  return (
    <Animated.View style={[styles.box, style]} pointerEvents="none">
      {covered ? (
        <View style={styles.center}>
          <View style={[styles.disc, styles.discShadow, { backgroundColor: look.shadow }]} />
          <View style={styles.disc}>
            <View style={styles.ring} />
            <Txt w="semibold" allowFontScaling={false} style={styles.lead}>
              Your lunch pick
            </Txt>
            <Txt w="display" allowFontScaling={false} style={styles.ready}>
              is ready
            </Txt>
          </View>
        </View>
      ) : (
        <>
          <Animated.View style={grow}>
            {faded && <Backing dishId={stop.dishId} color={look.flood} />}
            <View style={faded && styles.faded}>
              <DishCut dishId={stop.dishId} label={name} size={BASE} shadow={look.shadow} />
            </View>
          </Animated.View>
          {sticker && (
            <View style={styles.sticker}>
              <Sticker label={sticker} color={look.sticker} ink={look.onSticker} />
            </View>
          )}
          {pinned && <Image source={PIN} style={styles.pin} testID="pin" />}
        </>
      )}
    </Animated.View>
  );
}

/**
 * The outline of the painting and its shadow (`DishCut`) in the flood's own
 * color.  Under the faded painting it cannot be seen, but it keeps the road and
 * the rings on the map from showing through.
 */
function Backing({ dishId, color }: { dishId: number; color: string }) {
  const source = dishCut(dishId);
  return [
    { left: 0, top: 0 },
    { left: BASE * 0.038, top: BASE * 0.05 },
  ].map((at, i) =>
    source ? (
      <Image key={i} source={source} style={[styles.backing, at, { tintColor: color }]} testID="hero-backing" />
    ) : (
      <View key={i} style={[styles.backing, at]} testID="hero-backing">
        <View style={[styles.backingDisc, { backgroundColor: color }]} />
      </View>
    ),
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', left: 0, top: 0, width: BASE, height: BASE },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.45 },
  backing: { position: 'absolute', width: BASE, height: BASE },
  backingDisc: { margin: BASE * 0.1, width: BASE * 0.8, height: BASE * 0.8, borderRadius: BASE * 0.4 },
  sticker: { position: 'absolute', left: BASE / 2 + 68, top: BASE / 2 + 48 },
  pin: { position: 'absolute', left: BASE / 2 - 40, top: BASE / 2 - 98, width: 80, height: 96 },
  disc: {
    width: 282, height: 282, borderRadius: 141, backgroundColor: SHEET, alignItems: 'center', justifyContent: 'center',
  },
  discShadow: { position: 'absolute', left: 32 + 14, top: 32 + 16 },
  ring: { position: 'absolute', left: 16, right: 16, top: 16, bottom: 16, borderRadius: 125, borderWidth: 2, borderColor: RULE },
  lead: { fontSize: 16, color: SOFT },
  ready: { fontSize: 45, lineHeight: 52, letterSpacing: -1, color: '#2a1f17' },
});
