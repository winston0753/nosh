/** AsyncStorage as the on-device key-value store for personal mode. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeyValueStorage } from './events';

export const deviceStorage: KeyValueStorage = {
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: (k, v) => AsyncStorage.setItem(k, v),
  removeItem: (k) => AsyncStorage.removeItem(k),
};
