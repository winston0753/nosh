/**
 * Frame timing for the map risk test, measured only while the camera moves.
 *
 * "UI" is the thread that moves and draws the map; "JS" runs the app's logic.
 * Numbers reach React after a glide ends, so the readout never adds work to one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { addGap, addTiming, type Timing } from './timing';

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
  const js = useRef<{ frame: number; last: number; timing: Timing }>({ frame: 0, last: 0, timing: NONE });

  const onStart = useCallback(() => {
    const run = js.current;
    cancelAnimationFrame(run.frame);
    run.timing = NONE;
    run.last = performance.now();
    const tick = () => {
      const now = performance.now();
      run.timing = addGap(run.timing, now - run.last);
      run.last = now;
      run.frame = requestAnimationFrame(tick);
    };
    run.frame = requestAnimationFrame(tick);
  }, []);

  const onEnd = useCallback((ui: Timing) => {
    const run = js.current;
    cancelAnimationFrame(run.frame);
    const timing = run.timing;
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

  const lastTab = useSharedValue(tab.get());
  const lastHop = useSharedValue(hop.get());
  const still = useSharedValue(STILL_FRAMES);
  const ui = useSharedValue<Timing>(NONE);
  useFrameCallback(({ timeSincePreviousFrame }) => {
    const moved = tab.get() !== lastTab.get() || hop.get() !== lastHop.get();
    lastTab.set(tab.get());
    lastHop.set(hop.get());
    if (moved) {
      if (still.get() >= STILL_FRAMES) {
        ui.set({ frames: 0, ms: 0, slow: 0, worst: 0 });
        scheduleOnRN(onStart);
      }
      still.set(0);
      if (timeSincePreviousFrame !== null) ui.set(addGap(ui.get(), timeSincePreviousFrame));
    } else if (still.get() < STILL_FRAMES) {
      still.set(still.get() + 1);
      if (still.get() === STILL_FRAMES) scheduleOnRN(onEnd, ui.get());
    }
  });

  const reset = useCallback(() => setStats(EMPTY), []);
  return { stats, reset };
}
