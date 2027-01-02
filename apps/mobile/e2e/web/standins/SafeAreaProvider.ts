/**
 * Expo Router tells a web page that it has no notch and no home indicator. The library's own provider reads the
 * browser's, and the tests give the browser those of an iPhone (e2e/support/phone.ts).
 */
export { SafeAreaProvider } from 'react-native-safe-area-context';
