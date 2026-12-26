/**
 * Stand-ins for the native libraries the home screen moves with, for tests that
 * run without a phone.  Shared values hold what they are given; a `withTiming`
 * ends after its duration on Jest's fake timers and then calls back, as on a
 * phone, but nothing in between is drawn.  They prove the logic, not the motion.
 */

import React, { useState, type ReactNode } from 'react';
import { Image, Text, View } from 'react-native';

interface Timing {
  timing: true;
  to: unknown;
  ms: number;
  done?: (finished: boolean) => void;
}
const isTiming = (v: unknown): v is Timing => typeof v === 'object' && v !== null && 'timing' in v;

function holder(first: unknown) {
  let value = first;
  let running: { timer: ReturnType<typeof setTimeout>; done?: (finished: boolean) => void } | undefined;
  const stop = () => {
    const was = running;
    running = undefined;
    clearTimeout(was?.timer);
    was?.done?.(false);
  };
  return {
    get: () => value,
    set: (next: unknown) => {
      stop();
      if (!isTiming(next)) {
        value = next;
        return;
      }
      const timer = setTimeout(() => {
        running = undefined;
        value = next.to;
        next.done?.(true);
      }, next.ms);
      running = { timer, done: next.done };
    },
  };
}

export const reanimated = {
  __esModule: true,
  default: { Image, Text, View },
  Easing: { bezier: () => undefined, cubic: undefined, out: () => undefined },
  cancelAnimation: () => undefined,
  useAnimatedStyle: (style: () => object) => style(),
  useDerivedValue: (work: () => unknown) => ({ get: work }),
  useFrameCallback: () => undefined,
  useReducedMotion: () => false,
  useSharedValue: (first: unknown) => useState(() => holder(first))[0],
  withTiming: (to: unknown, config?: { duration?: number }, done?: (finished: boolean) => void): Timing => ({
    timing: true, to, ms: config?.duration ?? 300, done,
  }),
};

type Handler = (e: object, success?: boolean) => void;
export interface FakePan {
  handlers: Record<string, Handler>;
  enabledNow: boolean;
  /** The gestures that wait for this one. */
  blocks: unknown[];
}

/** Each option returns the gesture, as in the real builder; the handlers can be called by a test. */
function pan() {
  const gesture: Record<string, unknown> & FakePan = { handlers: {}, enabledNow: true, blocks: [] };
  for (const option of ['maxPointers', 'minDistance', 'activeOffsetX', 'failOffsetY']) gesture[option] = () => gesture;
  gesture.enabled = (on: boolean) => {
    gesture.enabledNow = on;
    return gesture;
  };
  gesture.blocksExternalGesture = (...others: unknown[]) => {
    gesture.blocks.push(...others);
    return gesture;
  };
  for (const name of ['onStart', 'onUpdate', 'onEnd'])
    gesture[name] = (handler: Handler) => {
      gesture.handlers[name] = handler;
      return gesture;
    };
  return gesture;
}

export const gestureHandler = {
  __esModule: true,
  Gesture: { Pan: pan },
  GestureDetector: ({ children }: { gesture: FakePan; children: ReactNode }) => children,
  GestureHandlerRootView: View,
};

export const worklets = {
  __esModule: true,
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
};

/** Set to make the map fail while it draws. */
export const mapFault = { on: false };
function StandInMap(props: object) {
  if (mapFault.on) throw new Error('no Skia');
  return <View testID="map-canvas" {...props} />;
}
export const mapCanvas = { loadMapCanvas: async () => ({ default: StandInMap }) };
