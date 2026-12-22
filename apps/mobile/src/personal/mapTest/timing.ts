/** Sums of frame gaps for the map risk test. */

/** A gap this many times the usual one means at least one missed frame, at 60 or 120 frames a second. */
const SLOW_TIMES = 1.5;

export interface Timing {
  frames: number;
  ms: number;
  slow: number;
  worst: number;
}

/** Sums one glide.  Its middle gap stands for the phone's usual one, so no refresh rate is assumed. */
export function timingOf(gaps: readonly number[]): Timing {
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)] ?? 0;
  return {
    frames: gaps.length,
    ms: gaps.reduce((sum, gap) => sum + gap, 0),
    slow: gaps.filter((gap) => gap > usual * SLOW_TIMES).length,
    worst: Math.max(0, ...gaps),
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
