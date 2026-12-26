/**
 * The tab control of the home screen and the map test: a dark pill that follows the finger between words.
 *
 * The pill is one ordinary view with a real width, drawn above the bar and below
 * the words.  Where it goes is worked out from the equal tab width, never from
 * measured positions, so it can never be missing while a measurement is.  Each
 * word has a cream copy on top that fades in as the pill covers it.
 */

import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { useFace } from '../taste/Txt';
import {
  AT_REST,
  coverAt,
  equalTabs,
  pillAt,
  squishAt,
  stepFeel,
  TAB_PADDING,
  tabWidth,
  type Feel,
  type Span,
} from '../tabMotion';

const INK = '#2a1f17';
const CREAM = '#fbf6ec';
/** Space between the bar's outline and the pill. */
const INSET = 3;
const OUTLINE = 1.5;
const TAB_HEIGHT = 44;
/** The largest text at which three equal tabs still fit a 320 pt wide phone. */
const MAX_TEXT_SCALE = 1.6;

interface Props {
  labels: readonly string[];
  /** The value that drives the camera: fractional while the map is dragged. */
  tab: SharedValue<number>;
  selected: number;
  onSelect: (index: number) => void;
}

export function TabSlider({ labels, tab, selected, onSelect }: Props) {
  const plain = useReducedMotion();
  // React state, not a shared value: on a phone, several shared value updates in a
  // row from JS each start from the same old value, so all but the last are lost.
  const [wordWidths, setWordWidths] = useState<readonly number[]>(() => labels.map(() => 0));
  const width = tabWidth(wordWidths);
  const tabs = equalTabs(labels.length, width, INSET);
  const feel = useFeel(tab, !plain);

  const pill = useDerivedValue(() => pillAt(tabs, tab.get(), feel.get(), plain));
  const place = useAnimatedStyle(() => {
    const { left, right } = pill.get();
    return { width: right - left, transform: [{ translateX: left }] };
  });

  return (
    <View style={styles.bar} testID="tab-bar">
      <Animated.View style={[styles.pill, place]} pointerEvents="none" collapsable={false} testID="tab-pill" />
      {labels.map((label, i) => (
        <Pressable
          key={label}
          onPress={() => onSelect(i)}
          // A minimum, not a fixed width, so a word is never cut before it is measured.
          style={[styles.tab, { minWidth: width }]}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: i === selected }}
        >
          <Word
            label={label}
            index={i}
            tab={tab}
            feel={feel}
            plain={plain}
            pill={pill}
            box={tabs[i]}
            width={wordWidths[i] || width - 2 * TAB_PADDING}
            onWidth={(measured) => setWordWidths((all) => all.map((old, n) => (n === i ? measured : old)))}
          />
        </Pressable>
      ))}
    </View>
  );
}

/** Speed and knock, worked out once a frame and left alone while nothing moves. */
function useFeel(tab: SharedValue<number>, active: boolean): SharedValue<Feel> {
  const feel = useSharedValue<Feel>(AT_REST);
  const lastTab = useSharedValue(0);
  // Kept the same between renders, as in useFrameStats.
  const onFrame = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';
      const now = tab.get();
      const before = lastTab.get();
      const f = feel.get();
      if (now === before && f.pace === 0 && f.knock === 0 && f.knockSpeed === 0) return;
      lastTab.set(now);
      feel.set(stepFeel(f, before, now, timeSincePreviousFrame ?? 0));
    },
    [tab, lastTab, feel],
  );
  useFrameCallback(onFrame, active);
  return feel;
}

interface WordProps {
  label: string;
  index: number;
  tab: SharedValue<number>;
  feel: SharedValue<Feel>;
  plain: boolean;
  pill: SharedValue<Span>;
  /** The tab this word is centered in. */
  box: Span;
  /** The word's own width, before any squish. */
  width: number;
  onWidth: (width: number) => void;
}

function Word({ label, index, tab, feel, plain, pill, box, width, onWidth }: WordProps) {
  const squish = useAnimatedStyle(() => {
    const { scaleX, scaleY, shift } = squishAt(index, tab.get(), feel.get(), plain);
    return { transform: [{ translateX: shift }, { scaleX }, { scaleY }] };
  });
  const face = useFace('display');
  // The ink word never fades: on the ink pill it cannot be seen anyway.
  const cream = useAnimatedStyle(() => ({ opacity: coverAt(pill.get(), box, width) }));
  return (
    <Animated.View style={squish}>
      <Text
        style={[styles.word, face, styles.ink]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_TEXT_SCALE}
        onLayout={(e) => onWidth(e.nativeEvent.layout.width)}
      >
        {label}
      </Text>
      <Animated.View style={[styles.over, cream]}>
        <Text style={[styles.word, face, styles.cream]} numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE}>
          {label}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: CREAM,
    borderColor: INK,
    borderWidth: OUTLINE,
    borderRadius: TAB_HEIGHT / 2 + INSET + OUTLINE,
    padding: INSET,
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: INSET,
    height: TAB_HEIGHT,
    borderRadius: TAB_HEIGHT / 2,
    backgroundColor: INK,
  },
  tab: { height: TAB_HEIGHT, alignItems: 'center', justifyContent: 'center', paddingHorizontal: TAB_PADDING },
  word: { fontSize: 17, letterSpacing: -0.2 },
  ink: { color: INK },
  // Wider than the word, so rounding can never cut its last letter.
  over: { position: 'absolute', left: -TAB_PADDING, right: -TAB_PADDING, top: 0, alignItems: 'center' },
  cream: { color: CREAM },
});
