/**
 * The map test's tab control: a dark pill that follows the finger between words.
 *
 * Everything moves on the UI thread, by transform only.  The pill is where two
 * bar-wide rounded boxes overlap: one sets its left edge and the other its right,
 * so it stretches without a layout pass and its ends stay round.  A second, light
 * copy of the words sits inside it, so each letter changes color exactly where the
 * pill covers it.
 */

import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { AT_REST, pillAt, squishAt, stepFeel, TAB_PADDING, tabWidth, type Feel, type Span } from './tabMotion';

const INK = '#2a1f17';
const CREAM = '#fbf6ec';
/** Space between the bar's edge and the pill. */
const INSET = 3;
/** The largest text at which three equal tabs still fit a 320 pt wide phone. */
const MAX_TEXT_SCALE = 1.6;
const NOWHERE: Span = { left: 0, right: 0 };

interface Props {
  labels: readonly string[];
  /** The value that drives the camera: fractional while the map is dragged. */
  tab: SharedValue<number>;
  selected: number;
  onSelect: (index: number) => void;
}

export function TabSlider({ labels, tab, selected, onSelect }: Props) {
  const plain = useReducedMotion();
  const spans = useSharedValue<Span[]>(labels.map(() => NOWHERE));
  const barWidth = useSharedValue(0);
  const [wordWidths, setWordWidths] = useState<readonly number[]>(() => labels.map(() => 0));
  // A minimum, not a fixed width, so a word is never wrapped before it is measured.
  const equal = { minWidth: tabWidth(wordWidths) };
  const feel = useFeel(tab, !plain);

  const pill = useDerivedValue(() => pillAt(spans.get(), tab.get(), feel.get(), plain));
  // Hidden until every word has been measured.
  const leftEdge = useAnimatedStyle(() => ({
    opacity: barWidth.get() > 0 && spans.get().every((s) => s.right > 0) ? 1 : 0,
    transform: [{ translateX: pill.get().left }],
  }));
  const rightEdge = useAnimatedStyle(() => ({
    transform: [{ translateX: pill.get().right - barWidth.get() - pill.get().left }],
  }));
  const wordsInPlace = useAnimatedStyle(() => ({
    transform: [{ translateX: barWidth.get() - pill.get().right }],
  }));

  return (
    <View style={styles.bar} onLayout={(e) => barWidth.set(e.nativeEvent.layout.width)}>
      {labels.map((label, i) => (
        <Pressable
          key={label}
          onPress={() => onSelect(i)}
          onLayout={(e) => {
            const { x, width } = e.nativeEvent.layout;
            spans.set((all) => all.map((s, n) => (n === i ? { left: x, right: x + width } : s)));
          }}
          style={[styles.tab, equal]}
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
            color={INK}
            onWidth={(width) => setWordWidths((all) => all.map((old, n) => (n === i ? width : old)))}
          />
        </Pressable>
      ))}

      <View
        style={styles.pillArea}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Animated.View style={[styles.edge, leftEdge]}>
          <Animated.View style={[styles.edge, styles.ink, rightEdge]}>
            <Animated.View style={[styles.words, wordsInPlace]}>
              {labels.map((label, i) => (
                <View key={label} style={[styles.tab, equal]}>
                  <Word label={label} index={i} tab={tab} feel={feel} plain={plain} color={CREAM} />
                </View>
              ))}
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </View>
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
  color: string;
  /** The word's own width, before any squish. */
  onWidth?: (width: number) => void;
}

function Word({ label, index, tab, feel, plain, color, onWidth }: WordProps) {
  const squish = useAnimatedStyle(() => {
    const { scaleX, scaleY, shift } = squishAt(index, tab.get(), feel.get(), plain);
    return { transform: [{ translateX: shift }, { scaleX }, { scaleY }] };
  });
  return (
    <Animated.Text
      style={[styles.word, { color }, squish]}
      maxFontSizeMultiplier={MAX_TEXT_SCALE}
      onLayout={onWidth && ((e) => onWidth(e.nativeEvent.layout.width))}
    >
      {label}
    </Animated.Text>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: CREAM, borderRadius: 25, padding: INSET },
  tab: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: TAB_PADDING },
  word: { fontSize: 16, fontWeight: '700' },
  pillArea: { position: 'absolute', left: 0, right: 0, top: INSET, bottom: INSET },
  edge: { ...StyleSheet.absoluteFill, borderRadius: 22, overflow: 'hidden' },
  ink: { backgroundColor: INK },
  words: { ...StyleSheet.absoluteFill, flexDirection: 'row', paddingHorizontal: INSET },
});
