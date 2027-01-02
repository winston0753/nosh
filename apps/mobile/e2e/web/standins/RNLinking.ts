/**
 * On a phone a link opens another app and Nosh stays where it is. expo-linking's web version leaves the page
 * instead. Here every link goes to `window.open`, which the tests write down (e2e/support/phone.ts).
 */

// The file that this one stands in for.
import RNLinking from '../../../node_modules/expo-linking/build/RNLinking.web.js';

export default {
  ...RNLinking,
  openURL: async (url: string) => void window.open(url),
  openSettings: async () => void window.open('app-settings:'),
};
