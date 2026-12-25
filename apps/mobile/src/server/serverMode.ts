/**
 * Where the taste map app gets its picks, history and settings, fixed at build time.
 * Off by default: then everything stays on the phone (D051).
 */

declare global {
  // Adds to globals.d.ts.
  namespace NodeJS {
    interface ProcessEnv {
      /** `server` takes picks, history and settings from the server. */
      readonly EXPO_PUBLIC_NOSH_SOURCE?: string;
    }
  }
}

export function readServerSource(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'server';
}

// Expo inlines EXPO_PUBLIC_* only for literal `process.env.NAME` references.
export const isServerSource = readServerSource(process.env.EXPO_PUBLIC_NOSH_SOURCE);
