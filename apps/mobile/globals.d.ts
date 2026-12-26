// Expo's Metro bundler inlines EXPO_PUBLIC_* variables at build time.
// Declare the minimal process.env shape needed to avoid @types/node.
declare namespace NodeJS {
  interface ProcessEnv {
    readonly EXPO_PUBLIC_API_URL?: string;
    readonly EXPO_PUBLIC_SUPABASE_URL?: string;
    readonly EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
    /** `personal` selects the on-device dish app (src/personal/mode.ts). */
    readonly EXPO_PUBLIC_NOSH_MODE?: string;
    /** `1` shows the map test outside Expo Go and development (src/personal/mapTest/enabled.ts). */
    readonly EXPO_PUBLIC_NOSH_MAP_TEST?: string;
    /** https:// address of the privacy policy; unset hides the link (src/privacyPolicy.ts). */
    readonly EXPO_PUBLIC_PRIVACY_POLICY_URL?: string;
  }
}

declare const process: {
  readonly env: NodeJS.ProcessEnv;
};

// The bundled pilot data file.  metro.config.js resolves this name to
// assets/pilot/data.json in personal mode when the file exists, and to an
// empty stub otherwise; src/personal/data.ts validates the shape at runtime.
declare module 'nosh-pilot-data' {
  const data: unknown;
  export default data;
}
