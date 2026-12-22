/**
 * The map risk test's one camera (taste map milestone 0).
 *
 * `tab` runs 0 (Flavor country) to 1 (Today) to 2 (You), and `hop` runs 0 to 1
 * while Today glides from one town to the next.  Both follow the finger, so every
 * in-between value is a valid camera.  All functions are worklets.
 */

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
}

export interface MapPoint {
  x: number;
  y: number;
}

/** 1 on the phone the mockups were drawn for. */
function fit(screen: Screen): number {
  'worklet';
  return Math.min(screen.w / 390, screen.h / 800);
}

export function countryCamera(screen: Screen): Camera {
  'worklet';
  const s = 0.355 * fit(screen);
  return { x: 560, y: 800 + (screen.h * 0.05) / s, s };
}

export function youCamera(screen: Screen): Camera {
  'worklet';
  const s = 0.62 * fit(screen);
  return { x: 640, y: 560 + (screen.h * 0.14) / s, s };
}

export function todayCamera(screen: Screen, town: MapPoint): Camera {
  'worklet';
  const s = 1.6 * fit(screen);
  return { x: town.x, y: town.y + (screen.h * 0.1) / s, s };
}

/** Zoom evenly and move the center so that the glide heads straight for its target. */
export function between(a: Camera, b: Camera, t: number): Camera {
  'worklet';
  const s = a.s * Math.pow(b.s / a.s, t);
  const u = Math.abs(b.s - a.s) < 1e-6 ? t : (1 / s - 1 / a.s) / (1 / b.s - 1 / a.s);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, s };
}

export function cameraAt(screen: Screen, tab: number, hop: number, from: MapPoint, to: MapPoint): Camera {
  'worklet';
  const flat = between(todayCamera(screen, from), todayCamera(screen, to), hop);
  // Pull back mid-hop so the map shows between the two towns.
  const today = { x: flat.x, y: flat.y, s: flat.s * (1 - 0.5 * Math.sin(Math.PI * hop)) };
  return tab <= 1 ? between(countryCamera(screen), today, tab) : between(today, youCamera(screen), tab - 1);
}

/** How far into Today the camera is: 0 on the other tabs, 1 on Today. */
export function todayAmount(tab: number): number {
  'worklet';
  return Math.max(0, 1 - Math.abs(tab - 1));
}

/** The tab a released sideways drag settles on: the next one after a quarter of the way, or a flick. */
export function settleTab(tab: number, startTab: number, tabsPerSecond: number): number {
  'worklet';
  const start = Math.round(startTab);
  const moved = tab + tabsPerSecond * 0.2 - start;
  const step = Math.abs(moved) > 0.25 ? Math.sign(moved) : 0;
  return Math.min(2, Math.max(0, start + step));
}

export function screenToMap(screen: Screen, camera: Camera, x: number, y: number): MapPoint {
  'worklet';
  return { x: camera.x + (x - screen.w / 2) / camera.s, y: camera.y + (y - screen.h / 2) / camera.s };
}
