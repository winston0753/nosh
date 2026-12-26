import Constants, { ExecutionEnvironment } from 'expo-constants';

/** The build-time switch: on only for exactly `1`. */
export function readMapTestFlag(raw: string | undefined): boolean {
  return raw === '1';
}

/**
 * The map risk test (taste map milestone 0) shows in Expo Go, in a development
 * bundle, and in a build made with EXPO_PUBLIC_NOSH_MAP_TEST=1.  In eas.json
 * only the owner's `personal` profile sets it.  `__DEV__` alone is not enough:
 * the test must run in Expo Go with development mode off.
 * Expo inlines the variable only when it is written out in full, as here.
 */
export const mapTestEnabled =
  __DEV__ ||
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
  readMapTestFlag(process.env.EXPO_PUBLIC_NOSH_MAP_TEST);
