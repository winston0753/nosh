/** Under an answer that waits on the phone (D078), so that nobody thinks it is in the account already. */

import React from 'react';
import { KEPT_NOTE } from '../afterLunch/logic';
import { isKept, type MealSession } from '../events';
import { MAX_TEXT_SCALE, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';

export default function KeptNote({ session, look }: { session: MealSession | null; look: RegionKey }) {
  if (!session || !isKept(session)) return null;
  return (
    <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={{ fontSize: 15.5, lineHeight: 21, color: look.soft }} accessibilityLiveRegion="polite" testID="kept-note">
      {KEPT_NOTE}
    </Txt>
  );
}
