/**
 * The red Go stub at the bottom of the ticket.  Pull it down past the
 * threshold, or tap it, to tear it off.  Tearing does not record Go: the
 * screen waits out the undo countdown first.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text } from 'react-native';
import { T } from '../theme';

export const TEAR_THRESHOLD = 70;
const TAP_SLOP = 6;

interface Props {
  torn: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  onTear: () => void;
}

export default function TicketStub({ torn, disabled, reduceMotion, onTear }: Props) {
  const [dy] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  // The responder is created once (recreating it mid-drag would reset the
  // gesture); its callbacks read the latest props from this ref.
  const latest = useRef({ disabled, torn, onTear });
  useEffect(() => {
    latest.current = { disabled, torn, onTear };
  });

  // Drop and fade when torn; come back on Undo.
  useEffect(() => {
    if (reduceMotion) {
      dy.setValue(torn ? 150 : 0);
      fade.setValue(torn ? 0 : 1);
      return;
    }
    Animated.parallel([
      Animated.timing(dy, { toValue: torn ? 150 : 0, duration: 260, useNativeDriver: true }),
      Animated.timing(fade, { toValue: torn ? 0 : 1, duration: 260, useNativeDriver: true }),
    ]).start();
  }, [torn, reduceMotion, dy, fade]);

  const pan = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- the ref is read in gesture callbacks, not during render
      PanResponder.create({
        onStartShouldSetPanResponder: () => !latest.current.disabled && !latest.current.torn,
        onMoveShouldSetPanResponder: () => !latest.current.disabled && !latest.current.torn,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => dy.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          const pulled = Math.max(0, g.dy);
          const tapped = Math.abs(g.dx) < TAP_SLOP && Math.abs(g.dy) < TAP_SLOP;
          if (pulled > TEAR_THRESHOLD || tapped) {
            latest.current.onTear();
          } else {
            Animated.spring(dy, { toValue: 0, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dy, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dy],
  );

  const rotate = dy.interpolate({ inputRange: [0, 140], outputRange: ['0deg', '9deg'], extrapolate: 'clamp' });

  return (
    <Animated.View
      {...pan.panHandlers}
      pointerEvents={torn ? 'none' : 'auto'}
      style={[styles.stub, disabled && styles.disabled, { opacity: fade, transform: [{ translateY: dy }, { rotate }] }]}
      accessible={!torn}
      accessibilityRole="button"
      accessibilityLabel="Go"
      accessibilityHint="Sets this as lunch. You can undo for 5 seconds."
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !latest.current.disabled && !latest.current.torn) onTear();
      }}
      testID="go"
    >
      <Text style={styles.go}>Go</Text>
      <Text style={styles.hint}>Pull down to tear off, or tap</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stub: {
    height: 76,
    flexShrink: 0,
    backgroundColor: T.red,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  disabled: { opacity: 0.6 },
  go: { color: '#fff', fontSize: 20, fontWeight: '800' },
  hint: { color: '#fff', fontSize: 12, fontWeight: '600', opacity: 0.9 },
});
