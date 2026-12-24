/**
 * The one camera behind Map, Today and You, carried over from the map test.
 *
 * `tab` runs 0 (Map) to 1 (Today) to 2 (You); `hop` runs 0 to 1 while Today
 * glides from one pick to the next.  Both follow the finger, so every value in
 * between is a valid camera.  All functions are worklets.
 */

import type { MapPoint } from './atlas';

export interface Camera {
  /** The map point at the center of the screen. */
  x: number;
  y: number;
  /** Screen points per map unit. */
  s: number;
}

export interface Screen {
  w: number;
  h: number;
  /** Below the tab control. */
  top: number;
  /** Top of the Map tab's sheet. */
  mapBottom: number;
  /** Top of the You tab's sheet. */
  youTop: number;
}

/** Where Today's painting sits: its center and its width. */
export interface Stage {
  y: number;
  size: number;
}

/** A painting is this wide in map units, a little wider than its town. */
export const PAINTING = 213.4;

/** Sees `point` at screen height `y`. */
export function aim(screen: Screen, point: MapPoint, y: number, s: number): Camera {
  'worklet';
  return { x: point.x, y: point.y + (screen.h / 2 - y) / s, s };
}

export function mapCamera(screen: Screen): Camera {
  'worklet';
  // The mockup shows 574 points of map between the tab control and the sheet.
  const s = 0.355 * Math.min(screen.w / 390, (screen.mapBottom - screen.top) / 574);
  return aim(screen, { x: 560, y: 800 }, (screen.top + screen.mapBottom) / 2, s);
}

export function youCamera(screen: Screen): Camera {
  'worklet';
  return aim(screen, { x: 700, y: 560 }, (screen.top + screen.youTop) / 2, 0.42 * (screen.w / 390));
}

/** Today's camera on a pick; with no pick on screen, the whole map. */
export function todayCamera(screen: Screen, stage: Stage, town: MapPoint | null): Camera {
  'worklet';
  return town ? aim(screen, town, stage.y, stage.size / PAINTING) : mapCamera(screen);
}

/** Zoom evenly and move the center so that the glide heads straight for its target. */
export function between(a: Camera, b: Camera, t: number): Camera {
  'worklet';
  const s = a.s * Math.pow(b.s / a.s, t);
  const u = Math.abs(b.s - a.s) < 1e-6 ? t : (1 / s - 1 / a.s) / (1 / b.s - 1 / a.s);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, s };
}

export function cameraAt(
  screen: Screen,
  stage: Stage,
  tab: number,
  hop: number,
  from: MapPoint | null,
  to: MapPoint | null,
): Camera {
  'worklet';
  const a = todayCamera(screen, stage, from);
  const b = todayCamera(screen, stage, to);
  const flat = hop > 0 ? between(a, b, hop) : a;
  // Pull back mid-hop so the map shows between two picks.
  const pull = from && to ? 1 - 0.5 * Math.sin(Math.PI * hop) : 1;
  const today = { x: flat.x, y: flat.y, s: flat.s * pull };
  return tab <= 1 ? between(mapCamera(screen), today, tab) : between(today, youCamera(screen), tab - 1);
}

/** Where a map point is on the screen. */
export function mapToScreen(screen: Screen, camera: Camera, p: MapPoint): MapPoint {
  'worklet';
  return { x: (p.x - camera.x) * camera.s + screen.w / 2, y: (p.y - camera.y) * camera.s + screen.h / 2 };
}

/** How far into tab `index` the screen is: 1 on it, 0 a whole tab away. */
export function tabAmount(tab: number, index: number): number {
  'worklet';
  return Math.max(0, 1 - Math.abs(tab - index));
}

/** How much deck position `index` is the pick on Today right now, 0 to 1. */
export function share(index: number, from: number, to: number, hop: number): number {
  'worklet';
  return (from === index ? 1 - hop : 0) + (to === index ? hop : 0);
}

/** The tab a released sideways drag settles on: the next one after a quarter of the way, or a flick. */
export function settleTab(tab: number, startTab: number, tabsPerSecond: number): number {
  'worklet';
  const start = Math.round(startTab);
  const moved = tab + tabsPerSecond * 0.2 - start;
  const step = Math.abs(moved) > 0.25 ? Math.sign(moved) : 0;
  return Math.min(2, Math.max(0, start + step));
}
