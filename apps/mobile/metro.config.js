// Learn more: https://docs.expo.dev/guides/customizing-metro/
const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Personal mode bundles the private pilot data (git-ignored, see
// scripts/copy-pilot-data.sh).  `nosh-pilot-data` resolves to it only in
// personal mode and only when the file exists; otherwise to an empty stub, so
// the default app never ships it and a missing file shows a clear message.
// After adding or removing the file, restart with `npx expo start -c`.
const PILOT_DATA = path.resolve(__dirname, 'assets/pilot/data.json');
const MISSING_STUB = path.resolve(__dirname, 'src/personal/data/missing.json');
const personal = (process.env.EXPO_PUBLIC_NOSH_MODE || '').trim().toLowerCase() === 'personal';

// An EAS cloud build of personal mode without the data would install an app
// that can only say "No dish data". Fail the build instead.
if (personal && process.env.EAS_BUILD && !fs.existsSync(PILOT_DATA)) {
  throw new Error(
    'Personal build has no dish data: run `npm run copy-pilot-data` before `eas build`.',
  );
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'nosh-pilot-data') {
    const filePath = personal && fs.existsSync(PILOT_DATA) ? PILOT_DATA : MISSING_STUB;
    return { type: 'sourceFile', filePath };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
