/** How the home screen moves: gliding between today's picks, and the swipes that start it. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { cancelAnimation, Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { settleTab, type Screen } from '../map/camera';
import type { MapMotion } from '../map/MapCanvas';
import type { Today } from '../useToday';

/** The tab Today is on. */
export const TODAY = 1;
export const YOU = 2;
export const GLIDE = { duration: 650, easing: Easing.bezier(0.5, 0, 0.15, 1) };
export const RELEASE = { duration: 380, easing: Easing.out(Easing.cubic) };

/**
 * One glide at a time; what is saved decides where it ends.  `next` passes on the
 * pick in front: the camera glides first, then the pass is saved.
 */
export function useGlides(today: Today, { hop, from, to }: MapMotion) {
  const { index } = today;
  const gliding = useRef(false);
  const landed = useRef(index);
  const [arrivals, setArrivals] = useState(0);
  const now = useRef({ today, index });
  useEffect(() => {
    now.current = { today, index };
  });

  const arrive = useCallback((n: number, passing: boolean) => {
    landed.current = n;
    const settle = () => {
      gliding.current = false;
      setArrivals((c) => c + 1); // checks below that the screen shows the pick it should
    };
    if (passing && now.current.index === n - 1) now.current.today.pass().then(settle);
    else settle();
  }, []);

  const glide = useCallback(
    (n: number, passing: boolean) => {
      gliding.current = true;
      to.set(n);
      hop.set(
        withTiming(1, GLIDE, () => {
          // Whether it finished or was cut short, the screen must end on a whole pick.
          from.set(n);
          hop.set(0);
          scheduleOnRN(arrive, n, passing);
        }),
      );
    },
    [to, hop, from, arrive],
  );

  // After a save, a failed save, "see them again" or a new lunch: go to the pick that is really in front.
  useEffect(() => {
    if (!gliding.current && landed.current !== index) glide(index, false);
  }, [index, arrivals, glide]);

  const next = useCallback(() => {
    if (!gliding.current && !now.current.today.busy && now.current.today.view.kind === 'pick') {
      glide(now.current.index + 1, true);
    } else if (!gliding.current) {
      hop.set(withTiming(0, RELEASE));
    }
  }, [glide, hop]);

  const isGliding = useCallback(() => gliding.current, []);
  return { next, isGliding };
}

interface Swipes {
  screen: Screen;
  motion: MapMotion;
  index: number;
  /** There is a pick in front, and nothing is being saved. */
  canPass: boolean;
  onTab: (tab: number) => void;
  onNext: () => void;
}

/**
 * Swipes: sideways between tabs, up for another pick.  Returns a maker, because
 * every layer that can be swiped needs a gesture of its own: one gesture cannot
 * serve two detectors.
 */
export function useSwipes({ screen, motion, index, canPass, onTab, onNext }: Swipes) {
  const { tab, hop, from, to } = motion;
  const axis = useSharedValue<'none' | 'undecided' | 'sideways' | 'up'>('none');
  const dragStart = useSharedValue(0);
  const dragOffset = useSharedValue(0);
  return (upToo: boolean) => {
    // Callbacks belong on the UI thread.  Babel sees to that by itself only in an unbroken
    // `Gesture.Pan()` chain, so each one also says 'worklet' (see workletBuild.test.ts).
    const pan = Gesture.Pan()
      .maxPointers(1)
      .onStart(() => {
        'worklet';
        axis.set('undecided');
      })
      .onUpdate((e) => {
        'worklet';
        // Pick the direction from the first real movement: some platforms start a drag at 0, 0.
        if (axis.get() === 'undecided' && Math.hypot(e.translationX, e.translationY) >= 4) {
          if (Math.abs(e.translationX) >= Math.abs(e.translationY)) {
            cancelAnimation(tab);
            axis.set('sideways');
            dragStart.set(tab.get());
            dragOffset.set(e.translationX);
          } else if (upToo && canPass && hop.get() === 0 && from.get() === index && Math.abs(tab.get() - TODAY) < 0.02) {
            axis.set('up');
            to.set(index + 1);
            dragOffset.set(e.translationY);
          } else {
            axis.set('none');
          }
        }
        if (axis.get() === 'sideways') {
          const at = dragStart.get() - (e.translationX - dragOffset.get()) / screen.w;
          // Past either end the map gives a little, then stops.
          tab.set(Math.min(2.08, Math.max(-0.08, at)));
        } else if (axis.get() === 'up') {
          hop.set(Math.min(0.9, Math.max(0, -(e.translationY - dragOffset.get()) / (screen.h * 0.6))));
        }
      })
      .onEnd((e, success) => {
        'worklet';
        if (axis.get() === 'sideways') {
          const at = settleTab(tab.get(), dragStart.get(), success ? -e.velocityX / screen.w : 0);
          tab.set(withTiming(at, RELEASE));
          scheduleOnRN(onTab, at);
        } else if (axis.get() === 'up') {
          if (success && hop.get() - (e.velocityY / screen.h) * 0.2 > 0.2) scheduleOnRN(onNext);
          else hop.set(withTiming(0, RELEASE));
        }
        axis.set('none');
      });
    // The You tab scrolls up and down itself.
    return upToo ? pan.minDistance(8) : pan.activeOffsetX([-14, 14]).failOffsetY([-10, 10]);
  };
}
