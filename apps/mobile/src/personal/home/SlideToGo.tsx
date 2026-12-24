/**
 * "Slide to go": drag the thumb to the end, or tap the bar.  Its width comes from
 * the screen, never from a measurement, and the thumb is a plain sized view.
 */

import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { dishCut } from '../dishCuts';
import { MAX_TEXT_SCALE, SHEET, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';
import { Chevron } from './icons';

const HEIGHT = 70;
const THUMB = 60;
const EDGE = 5;
const BOWL = require('../../../assets/taste/bowl.png');

interface Props {
  /** The swipe of the layer around the bar.  It waits for the bar, so a drag that starts here never changes tabs. */
  swipe: ReturnType<typeof Gesture.Pan>;
  width: number;
  look: RegionKey;
  dishId: number;
  restaurant: string;
  disabled: boolean;
  onGo: () => void;
}

export default function SlideToGo({ swipe, width, look, dishId, restaurant, disabled, onGo }: Props) {
  const travel = width - THUMB - 2 * EDGE;
  const x = useSharedValue(0);
  const [tries, setTries] = useState(0);
  // Go replaces this bar.  If it did not (something was still saving), the thumb returns.
  useEffect(() => {
    if (tries === 0) return;
    const back = setTimeout(() => x.set(withTiming(0, { duration: 250 })), 700);
    return () => clearTimeout(back);
  }, [tries, x]);
  const finish = () => {
    onGo();
    setTries((n) => n + 1);
  };

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .maxPointers(1)
    .activeOffsetX([-8, 8])
    .blocksExternalGesture(swipe)
    .onUpdate((e) => {
      'worklet';
      x.set(Math.min(travel, Math.max(0, e.translationX)));
    })
    .onEnd((e) => {
      'worklet';
      const far = x.get() + e.velocityX * 0.12;
      if (x.get() > travel * 0.5 && far > travel * 0.75) {
        x.set(withTiming(travel, { duration: 120 }));
        scheduleOnRN(finish);
      } else {
        x.set(withTiming(0, { duration: 250 }));
      }
    });

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const passed = useAnimatedStyle(() => ({ width: HEIGHT + x.get(), opacity: Math.min(1, x.get() / 12) }));
  const hint = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - x.get() / 150) }));

  return (
    <GestureDetector gesture={pan}>
      <View>
        <Pressable
          onPress={finish}
          disabled={disabled}
          style={[styles.bar, { width, backgroundColor: look.bar }]}
          accessibilityRole="button"
          accessibilityLabel={`Go to ${restaurant}`}
          accessibilityHint="Slide the picture to the right, or tap"
          accessibilityState={{ disabled }}
          testID="go"
        >
          <Animated.View style={[styles.passed, { backgroundColor: look.barFill }, passed]} />
          <Animated.View style={[styles.hint, hint]}>
            <Txt w="display" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.words, { color: look.onBar }]}>
              Slide to go
            </Txt>
            <View style={styles.arrows}>
              <Chevron way="right" color={look.onBar} size={12} weight={3} />
              <Chevron way="right" color={look.onBar} size={12} weight={3} />
            </View>
          </Animated.View>
          <Animated.View style={[styles.thumb, thumb]}>
            <Image source={dishCut(dishId) ?? BOWL} style={styles.picture} />
          </Animated.View>
        </Pressable>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  bar: { height: HEIGHT, borderRadius: HEIGHT / 2 },
  passed: { position: 'absolute', left: 0, top: 0, height: HEIGHT, borderRadius: HEIGHT / 2 },
  hint: {
    position: 'absolute', left: 84, right: 24, top: 0, height: HEIGHT, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between',
  },
  words: { fontSize: 27, letterSpacing: -0.6 },
  arrows: { flexDirection: 'row' },
  thumb: {
    position: 'absolute', left: EDGE, top: EDGE, width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 3,
    borderColor: '#ffffff', backgroundColor: SHEET, alignItems: 'center', justifyContent: 'center',
  },
  picture: { width: 50, height: 50 },
});
