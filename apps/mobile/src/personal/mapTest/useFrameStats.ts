/**
 * Frame timing for the map risk test, measured only while the camera moves.
 *
 * "UI" is the thread that moves and draws the map; "JS" runs the app's logic.
 * Numbers reach React after a glide ends, so the readout never adds work to one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFrameCallback, useSharedValue, type FrameInfo, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { addTiming, timingOf, type Timing } from './timing';

/** Frames without movement before a glide counts as over. */
const STILL_FRAMES = 6;

export interface FrameStats {
  lastUi: Timing;
  lastJs: Timing;
  allUi: Timing;
  allJs: Timing;
}

const NONE: Timing = { frames: 0, ms: 0, slow: 0, worst: 0 };
const EMPTY: FrameStats = { lastUi: NONE, lastJs: NONE, allUi: NONE, allJs: NONE };

/** Times every glide of `tab` and `hop`. */
export function useFrameStats(tab: SharedValue<number>, hop: SharedValue<number>) {
  const [stats, setStats] = useState<FrameStats>(EMPTY);
  const js = useRef<{ frame: number; last: number; gaps: number[] }>({ frame: 0, last: 0, gaps: [] });

  const onStart = useCallback(() => {
    const run = js.current;
    cancelAnimationFrame(run.frame);
    run.gaps = [];
    run.last = performance.now();
    const tick = () => {
      const now = performance.now();
      run.gaps.push(now - run.last);
      run.last = now;
      run.frame = requestAnimationFrame(tick);
    };
    run.frame = requestAnimationFrame(tick);
  }, []);

  const onEnd = useCallback((uiGaps: number[]) => {
    const run = js.current;
    cancelAnimationFrame(run.frame);
    const ui = timingOf(uiGaps);
    const timing = timingOf(run.gaps);
    setStats((s) => ({
      lastUi: ui,
      lastJs: timing,
      allUi: addTiming(s.allUi, ui),
      allJs: addTiming(s.allJs, timing),
    }));
  }, []);

  useEffect(() => {
    const run = js.current;
    return () => cancelAnimationFrame(run.frame);
  }, []);

  // Both start at 0, as `tab` and `hop` do, so the first frame is not taken for a glide.
  const lastTab = useSharedValue(0);
  const lastHop = useSharedValue(0);
  const still = useSharedValue(STILL_FRAMES);
  const gaps = useSharedValue<number[]>([]);
  // Kept the same between renders: a new function would be registered again, and
  // Reanimated reports no gap for the first frame after that.
  const onFrame = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';
      const moved = tab.get() !== lastTab.get() || hop.get() !== lastHop.get();
      lastTab.set(tab.get());
      lastHop.set(hop.get());
      if (moved) {
        if (still.get() >= STILL_FRAMES) {
          gaps.set([]);
          scheduleOnRN(onStart);
        }
        still.set(0);
        if (timeSincePreviousFrame !== null) {
          // Adds in place: copying the list on every frame would slow a long drag.
          gaps.modify((list) => {
            'worklet';
            list.push(timeSincePreviousFrame);
            return list;
          }, false);
        }
      } else if (still.get() < STILL_FRAMES) {
        still.set(still.get() + 1);
        if (still.get() === STILL_FRAMES) scheduleOnRN(onEnd, gaps.get());
      }
    },
    [tab, hop, lastTab, lastHop, still, gaps, onStart, onEnd],
  );
  useFrameCallback(onFrame);

  const reset = useCallback(() => setStats(EMPTY), []);
  return { stats, reset };
}
