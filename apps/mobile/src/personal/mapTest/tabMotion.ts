/**
 * The movement of the map test's tab control, as plain maths.
 *
 * `tab` is the same 0 to 2 value that drives the camera, so the pill is always
 * where the finger put it.  `Feel` adds what that position cannot show: how fast
 * it is going, and a small knock on arrival.  All functions but `tabWidth` and
 * `equalTabs` are worklets.
 */

/** The left and right edges of one tab, or of the pill, measured from inside the bar's outline. */
export interface Span {
  left: number;
  right: number;
}

/** Signed values are positive to the right. */
export interface Feel {
  /** Smoothed speed, from -1 to 1. */
  pace: number;
  /** The spring that settles an arrival: about 1 at its peak, then back to 0. */
  knock: number;
  knockSpeed: number;
  /** A whole tab has been left, so the next arrival gets a knock. */
  away: boolean;
}

export interface Squish {
  scaleX: number;
  scaleY: number;
  shift: number;
}

export const AT_REST: Feel = { pace: 0, knock: 0, knockSpeed: 0, away: false };

/** Tabs per second that count as full speed. */
const FULL_SPEED = 4;
const PACE_MS = 40;
/** The knock is over in about 0.3 s, with one small swing back. */
const SPRING = 28;
const DAMPING = 0.5;
const KNOCK_SPEED = 51;
/** Faster than this near a whole tab means passing through it, not arriving. */
const ARRIVING_SPEED = 2.5;

/** The width of every tab, unless a word at the phone's text size needs more. */
const TAB_WIDTH = 84;
/** The least space on each side of a word. */
export const TAB_PADDING = 10;

/** One width for all tabs, from the measured widths of their words. */
export function tabWidth(words: readonly number[]): number {
  return Math.max(TAB_WIDTH, Math.ceil(Math.max(...words)) + 2 * TAB_PADDING);
}

/** Where `count` tabs of one width sit, after `inset` points of space. */
export function equalTabs(count: number, width: number, inset: number): Span[] {
  return Array.from({ length: count }, (_, i) => ({ left: inset + i * width, right: inset + (i + 1) * width }));
}

function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, value));
}

/** One frame of `ms` in which the tab value went from `before` to `tab`. */
export function stepFeel(feel: Feel, before: number, tab: number, ms: number): Feel {
  'worklet';
  if (ms <= 0) return feel;
  const velocity = ((tab - before) * 1000) / ms;
  const target = clamp(velocity / FULL_SPEED, -1, 1);
  const pace = target + (feel.pace - target) * Math.exp(-ms / PACE_MS);

  let { knock, knockSpeed, away } = feel;
  const offset = Math.abs(tab - Math.round(tab));
  if (offset > 0.25) {
    away = true;
  } else if (away && offset < 0.08 && Math.abs(velocity) < ARRIVING_SPEED) {
    away = false;
    knockSpeed += Math.sign(velocity) * KNOCK_SPEED;
  }
  // Short steps keep the spring alike at 60 and 120 Hz.  A long stall is not replayed.
  const seconds = Math.min(ms, 64) / 1000;
  const steps = Math.ceil(seconds / 0.004);
  for (let i = 0; i < steps; i++) {
    knockSpeed -= ((SPRING * SPRING * knock + 2 * DAMPING * SPRING * knockSpeed) * seconds) / steps;
    knock += (knockSpeed * seconds) / steps;
  }

  const still = velocity === 0 && Math.abs(pace) < 0.005 && Math.abs(knock) < 0.01 && Math.abs(knockSpeed) < 0.3;
  return still ? { ...AT_REST, away } : { pace, knock, knockSpeed, away };
}

/**
 * The pill between its two nearest tabs.  The edge in front runs ahead and the one
 * behind catches up, whichever way it moves.  `plain` (Reduce Motion) only slides.
 */
export function pillAt(tabs: readonly Span[], tab: number, feel: Feel, plain: boolean): Span {
  'worklet';
  const last = tabs.length - 1;
  const at = clamp(tab, 0, last);
  const i = Math.min(Math.floor(at), last - 1);
  const p = at - i;
  const a = tabs[i];
  const b = tabs[i + 1];
  const leftPart = plain ? p : Math.pow(p, 1.7);
  const rightPart = plain ? p : 1 - Math.pow(1 - p, 1.7);
  const left = a.left + (b.left - a.left) * leftPart;
  const right = a.right + (b.right - a.right) * rightPart;
  if (plain) return { left, right };

  // Speed drags the back edge out; the knock then pushes it in against the front one.
  // Pulled past either end, the pill is pressed against the end of the bar.
  const press = (tab - at) * 100;
  const { pace, knock } = feel;
  return {
    left: Math.max(tabs[0].left, left - Math.max(0, pace) * 9 + Math.max(0, knock) * 7 + Math.max(0, press)),
    right: Math.min(tabs[last].right, right - Math.min(0, pace) * 9 + Math.min(0, knock) * 7 + Math.min(0, press)),
  };
}

/** How much of a word of `width`, centered in its tab, is under the pill: 0 to 1. */
export function coverAt(pill: Span, tab: Span, width: number): number {
  'worklet';
  const start = (tab.left + tab.right - width) / 2;
  const covered = Math.min(pill.right, start + width) - Math.max(pill.left, start);
  return clamp(covered / width, 0, 1);
}

/** How word `index` gives way: most when the pill is halfway onto or off it. */
export function squishAt(index: number, tab: number, feel: Feel, plain: boolean): Squish {
  'worklet';
  const distance = Math.abs(tab - index);
  if (plain || distance >= 1) return { scaleX: 1, scaleY: 1, shift: 0 };
  const passing = Math.sin(Math.PI * distance);
  const under = 1 - distance;
  // A slow drag squishes to 0.86; a fast one a little more, to 0.83 at most.
  const amount = Math.min(1.2, passing * (1 + 0.2 * Math.abs(feel.pace)) + under * 0.35 * Math.abs(feel.knock));
  return {
    scaleX: 1 - 0.14 * amount,
    scaleY: 1 + 0.07 * amount,
    shift: 5 * feel.pace * passing + 2.5 * feel.knock * under,
  };
}
