/**
 * The face-down pick at lunch (optional, Settings → "Turn over the pick at
 * lunch"): an airmail-bordered card the user turns over to see the ticket.
 * Under Reduce Motion it swaps without the flip.
 */

import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSerif } from '../fonts';
import { T } from '../theme';
import { TicketButton } from './TicketButton';

const STRIPE = 12;
const STRIPE_COLORS = [T.red, T.cream, T.ground, T.cream];
const FIELD = 1400; // big enough to cover a Pro Max card when turned 45°
const STRIPES = Array.from({ length: Math.ceil(FIELD / STRIPE) }, (_, i) => STRIPE_COLORS[i % 4]);

interface Props {
  dateLabel: string;
  openAt: string;
  reduceMotion: boolean;
  onRevealed: () => void;
}

export default function RevealCard({ dateLabel, openAt, reduceMotion, onRevealed }: Props) {
  const serif = useSerif();
  const [turn] = useState(() => new Animated.Value(0));
  const turning = useRef(false);

  const reveal = () => {
    if (turning.current) return;
    turning.current = true;
    if (reduceMotion) {
      onRevealed();
      return;
    }
    Animated.timing(turn, { toValue: 1, duration: 200, useNativeDriver: true }).start(() => onRevealed());
  };

  const rotateY = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] });

  return (
    <Animated.View style={[styles.card, { transform: [{ perspective: 1000 }, { rotateY }] }]}>
      <View style={styles.stripes} pointerEvents="none">
        {STRIPES.map((color, i) => (
          <View key={i} style={{ width: STRIPE, backgroundColor: color }} />
        ))}
      </View>
      <View style={styles.panel}>
        <Text style={styles.date}>{dateLabel} · LUNCH</Text>
        <Text style={[styles.title, serif ? { fontFamily: serif } : styles.titleFallback]} accessibilityRole="header">
          Your lunch pick is ready.
        </Text>
        <Text style={styles.body}>One dish, one restaurant downtown, open at {openAt}.</Text>
        <TicketButton label="Turn it over" kind="primary" onPress={reveal} style={styles.btn} testID="turn-over" />
      </View>
    </Animated.View>
  );
}

/** Finishes the turn: the ticket swings in from edge-on. */
export function FlipIn({ active, reduceMotion, children }: { active: boolean; reduceMotion: boolean; children: ReactNode }) {
  const [turn] = useState(() => new Animated.Value(active && !reduceMotion ? 1 : 0));
  useEffect(() => {
    if (!active || reduceMotion) return;
    Animated.timing(turn, { toValue: 0, duration: 220, useNativeDriver: true }).start();
  }, [active, reduceMotion, turn]);
  const rotateY = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-90deg'] });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ perspective: 1000 }, { rotateY }] }]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, borderRadius: 18, overflow: 'hidden', backgroundColor: T.cream },
  stripes: {
    position: 'absolute',
    width: FIELD,
    height: FIELD,
    left: '50%',
    top: '50%',
    marginLeft: -FIELD / 2,
    marginTop: -FIELD / 2,
    flexDirection: 'row',
    transform: [{ rotate: '45deg' }],
  },
  panel: {
    ...StyleSheet.absoluteFill,
    margin: 10,
    borderRadius: 10,
    backgroundColor: T.cream,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  date: { fontSize: 11, fontWeight: '700', letterSpacing: 0.9, color: T.key },
  title: { fontSize: 28, lineHeight: 33, color: T.ink, textAlign: 'center' },
  titleFallback: { fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21, color: T.body, textAlign: 'center' },
  btn: { borderRadius: 25, paddingHorizontal: 22, marginTop: 4 },
});
