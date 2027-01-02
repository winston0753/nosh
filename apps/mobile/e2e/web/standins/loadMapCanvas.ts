/** On the web Skia draws with CanvasKit, which must be loaded before any module that uses Skia. The file comes from the test server. */

import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

export const loadMapCanvas = async () => {
  await LoadSkiaWeb({ locateFile: (file: string) => `/${file}` });
  return import('../../../src/personal/map/MapCanvas');
};
