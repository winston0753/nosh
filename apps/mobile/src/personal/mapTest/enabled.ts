import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * The map risk test (taste map milestone 0) shows only in Expo Go or a
 * development bundle, never in a TestFlight build.  `__DEV__` alone is not
 * enough: the test must run in Expo Go with development mode off.
 */
export const mapTestEnabled =
  __DEV__ || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
