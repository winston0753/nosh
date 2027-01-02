/**
 * What a browser build needs that the phone does not, added to metro.config.js only with
 * NOSH_E2E=1, which only e2e/web/build.mjs sets. Nothing here is in an iOS build.
 *
 * - Modules without a browser version get a stand-in from ./standins.
 * - `nosh-pilot-data` is the invented data of the tests.
 * - Skia's CanvasKit expects Node's modules; in a browser it never uses them.
 */
const path = require('path');

const standin = (name) => path.resolve(__dirname, 'standins', name);

/** By the name that is imported. */
const BY_NAME = {
  'expo-notifications': standin('expo-notifications.ts'),
  'expo-secure-store': standin('expo-secure-store.ts'),
  'nosh-pilot-data': path.resolve(__dirname, '../fixtures/pilot-data.json'),
};
/** By the file that the import leads to. */
const BY_FILE = [
  [path.join('react-native-web', 'dist', 'exports', 'Alert', 'index.js'), standin('Alert.ts')],
  [path.join('expo-linking', 'build', 'Linking.js'), standin('Linking.ts')],
  [path.join('expo-linking', 'build', 'RNLinking.web.js'), standin('RNLinking.ts')],
  [path.join('expo-router', 'build', 'SafeAreaProvider.js'), standin('SafeAreaProvider.ts')],
  [path.join('src', 'personal', 'map', 'loadMapCanvas.ts'), standin('loadMapCanvas.ts')],
];
const NODE_ONLY = new Set(['fs', 'path']);

module.exports = function forBrowserTests(config) {
  if (process.env.EAS_BUILD) throw new Error('NOSH_E2E is for the browser tests, not for a build for a phone.');
  const before = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (platform !== 'web') return before(context, moduleName, platform);
    if (BY_NAME[moduleName]) return { type: 'sourceFile', filePath: BY_NAME[moduleName] };
    if (NODE_ONLY.has(moduleName) && context.originModulePath.includes('canvaskit-wasm')) return { type: 'empty' };
    const found = before(context, moduleName, platform);
    if (found.type !== 'sourceFile') return found;
    const swap = BY_FILE.find(([file, to]) => found.filePath.endsWith(path.sep + file) && context.originModulePath !== to);
    return swap ? { type: 'sourceFile', filePath: swap[1] } : found;
  };
};
