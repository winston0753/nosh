/** expo-linking has no settings to open on the web and throws before it asks RNLinking. Here that is written down like any link. */

// The file that this one stands in for. Its own `openSettings` gives way to the one below, as a module's own names do.
// eslint-disable-next-line import/export
export * from '../../../node_modules/expo-linking/build/Linking.js';

// eslint-disable-next-line import/export
export const openSettings = async () => void window.open('app-settings:');
