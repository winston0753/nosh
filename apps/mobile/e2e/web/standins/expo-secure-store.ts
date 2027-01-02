/** The iPhone's Keychain has no browser version. This one is plain localStorage: fine for invented accounts only. */

import { KEYS } from '../bridge';

export const getItemAsync = async (key: string) => localStorage.getItem(KEYS.secure + key);
export const setItemAsync = async (key: string, value: string) => localStorage.setItem(KEYS.secure + key, value);
export const deleteItemAsync = async (key: string) => localStorage.removeItem(KEYS.secure + key);
