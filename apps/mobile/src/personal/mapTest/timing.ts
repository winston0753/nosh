/** Sums of frame gaps for the map risk test. */

/** A gap this long means at least one missed frame, even at 60 frames a second. */
const SLOW_MS = 25;

export interface Timing {
  frames: number;
  ms: number;
  slow: number;
  worst: number;
}

export function addGap(t: Timing, gap: number): Timing {
  'worklet';
  return {
    frames: t.frames + 1,
    ms: t.ms + gap,
    slow: t.slow + (gap > SLOW_MS ? 1 : 0),
    worst: Math.max(t.worst, gap),
  };
}

export function addTiming(a: Timing, b: Timing): Timing {
  return {
    frames: a.frames + b.frames,
    ms: a.ms + b.ms,
    slow: a.slow + b.slow,
    worst: Math.max(a.worst, b.worst),
  };
}

export function perSecond(t: Timing): number {
  return t.ms > 0 ? Math.round((t.frames * 1000) / t.ms) : 0;
}
