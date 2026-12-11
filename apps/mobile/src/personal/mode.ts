/**
 * Which experience the app runs, fixed at build time.
 *
 * - `server` (default, EXPO_PUBLIC_NOSH_MODE unset): the restaurant-shaped app
 *   with sign-in and the FastAPI backend, unchanged.
 * - `personal` (EXPO_PUBLIC_NOSH_MODE=personal): the owner-only, on-device,
 *   dish-first app (D051).  No sign-in, no backend, no network calls of its own.
 */

export type NoshMode = 'server' | 'personal';

export function readNoshMode(value: string | undefined): NoshMode {
  return value?.trim().toLowerCase() === 'personal' ? 'personal' : 'server';
}

// Expo inlines EXPO_PUBLIC_* only for literal `process.env.NAME` references.
export const noshMode: NoshMode = readNoshMode(process.env.EXPO_PUBLIC_NOSH_MODE);

export const isPersonalMode = noshMode === 'personal';
