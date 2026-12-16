/**
 * The pick ticket: header, picture, dish name, fields, perforation and the Go
 * stub, with one or two cream cards peeking below.  Swipe it left for the next
 * pick (recorded as "Another", which is not a dislike); a right swipe snaps
 * back.  While the Go undo runs, the fields give way to "Lunch is set at …"
 * and an Undo countdown.
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { formatMinutes, formatPrice } from '../data';
import type { Candidate } from '../rank';
import { T } from '../theme';
import { DishName, FieldGrid, Perforation, TicketHeader, TicketPicture, ticketStyles } from './TicketParts';
import TicketStub from './TicketStub';

export const SWIPE_THRESHOLD = 90;
const FLICK_VELOCITY = 0.8;

export interface TicketHandle {
  /** Fly the ticket off to the left and record Another (the button path). */
  next: () => void;
}

interface Props {
  c: Candidate;
  pickNumber: number;
  deckSize: number;
  behind: number;
  busy: boolean;
  reduceMotion: boolean;
  /** Seconds left on the Go undo, or null when the stub is not torn. */
  undoLeft: number | null;
  /** Go is being saved: Undo is no longer offered. */
  committing: boolean;
  /** Record Another for this candidate; resolves true when it was saved. */
  onNext: () => Promise<boolean>;
  onTear: () => void;
  onUndo: () => void;
  onOpenInfo: () => void;
}

const Ticket = forwardRef<TicketHandle, Props>(function Ticket(props, ref) {
  const { c, pickNumber, deckSize, behind, busy, reduceMotion, undoLeft } = props;
  const torn = undoLeft !== null;
  const { width } = useWindowDimensions();
  const [x] = useState(() => new Animated.Value(0));
  const flying = useRef(false);
  const [isFlying, setIsFlying] = useState(false);
  const latest = useRef({ props, torn });
  useEffect(() => {
    latest.current = { props, torn };
  });

  const next = useCallback(() => {
    const p = latest.current.props;
    if (flying.current || p.busy || latest.current.torn) return;
    flying.current = true;
    setIsFlying(true);
    const finish = () => {
      p.onNext().then((saved) => {
        // On success this ticket is replaced by the next one (it is keyed by
        // candidate); only a failed save brings it back.
        if (!saved) {
          x.setValue(0);
          flying.current = false;
          setIsFlying(false);
        }
      });
    };
    if (p.reduceMotion) {
      x.setValue(0);
      finish();
      return;
    }
    Animated.timing(x, { toValue: -width * 1.3, duration: 220, useNativeDriver: true }).start(finish);
  }, [x, width]);

  useImperativeHandle(ref, () => ({ next }), [next]);

  // A pick being passed (flying off), saved, or already torn cannot be torn.
  const tearIfIdle = () => {
    if (flying.current || latest.current.props.busy || latest.current.torn) return;
    props.onTear();
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          !latest.current.torn &&
          !latest.current.props.busy &&
          !flying.current &&
          Math.abs(g.dx) > 8 &&
          Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_e, g) => x.setValue(g.dx < 0 ? g.dx : g.dx * 0.15),
        onPanResponderRelease: (_e, g) => {
          if (g.dx < -SWIPE_THRESHOLD || (g.vx < -FLICK_VELOCITY && g.dx < -30)) next();
          else Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [x, next],
  );

  const rotate = x.interpolate({ inputRange: [-400, 0, 400], outputRange: ['-18deg', '0deg', '18deg'] });
  const stamp = x.interpolate({ inputRange: [-SWIPE_THRESHOLD, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  const price = formatPrice(c.offer.price);

  return (
    <View style={StyleSheet.absoluteFill}>
      {!torn && behind >= 2 && <View style={[styles.behind, styles.behind2]} />}
      {!torn && behind >= 1 && <View style={[styles.behind, styles.behind1]} />}
      <Animated.View style={[styles.top, { transform: [{ translateX: x }, { rotate }] }]}>
        <Animated.View style={ticketStyles.body} {...pan.panHandlers}>
          <TicketHeader left={c.isNew ? 'NEW TO YOU' : 'FAMILIAR'} right={`PICK ${pickNumber} OF ${deckSize}`} />
          <TicketPicture dishId={c.dishId} name={c.dish.name} country={c.dish.country} role={c.dish.role} />
          <DishName name={c.dish.name} />
          {torn ? (
            <View style={styles.set}>
              <Text style={ticketStyles.text} accessibilityLiveRegion="polite">
                Lunch is set at <Text style={ticketStyles.strong}>{c.restaurant.name}</Text>, {c.restaurant.address}.
              </Text>
              {props.committing ? (
                <View style={styles.undo}>
                  <Text style={styles.undoText}>Saving…</Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={props.onUndo}
                  style={styles.undo}
                  accessibilityRole="button"
                  accessibilityLabel={`Undo, ${undoLeft} seconds left`}
                  testID="undo-go"
                >
                  <Text style={styles.undoText}>Undo · {undoLeft}s</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <FieldGrid
              fields={[
                {
                  label: 'RESTAURANT',
                  value: c.restaurant.name,
                  onPress: props.onOpenInfo,
                  hint: 'Shows the address, today’s hours and the menu wording',
                  testID: 'restaurant-info',
                },
                { label: 'OPEN TILL', value: formatMinutes(c.openUntil) },
                { label: 'PRICE AS LISTED', value: price ?? '—' },
                { label: 'FROM', value: c.dish.country },
              ]}
            />
          )}
          <Animated.View style={[styles.stamp, { opacity: stamp }]} pointerEvents="none" accessible={false}>
            <Text style={styles.stampText}>NEXT</Text>
          </Animated.View>
        </Animated.View>
        <Perforation roundedBottom={torn} />
        <TicketStub torn={torn} disabled={busy || isFlying} reduceMotion={reduceMotion} onTear={tearIfIdle} />
      </Animated.View>
    </View>
  );
});

export default Ticket;

const styles = StyleSheet.create({
  behind: { ...StyleSheet.absoluteFill, borderRadius: 18, transformOrigin: 'bottom' },
  behind1: {
    backgroundColor: T.behind1,
    transform: [{ translateY: 9 }, { scale: 0.95 }],
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 6 },
  },
  behind2: { backgroundColor: T.behind2, transform: [{ translateY: 18 }, { scale: 0.9 }] },
  top: {
    ...StyleSheet.absoluteFill,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 13,
    shadowOffset: { width: 0, height: 14 },
  },
  set: { gap: 4, flexShrink: 0 },
  undo: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  undoText: { fontSize: 15, fontWeight: '600', color: T.key },
  stamp: {
    position: 'absolute',
    top: 40,
    right: 18,
    transform: [{ rotate: '12deg' }],
    borderWidth: 3,
    borderColor: T.ink,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: 'rgba(255,248,238,0.85)',
  },
  stampText: { fontSize: 22, fontWeight: '800', letterSpacing: 1.3, color: T.ink },
});
