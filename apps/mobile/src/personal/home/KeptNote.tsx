/**
 * Under an answer that waits on the phone (D078), so that nobody thinks it is in the
 * account already.  It comes a moment after the answer: put it above the buttons, which
 * then stay where they are, because the sheets stand on the bottom edge.
 */

import React, { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { KEPT_NOTE } from '../afterLunch/logic';
import { isKept, type MealSession } from '../events';
import { MAX_TEXT_SCALE, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';

/** The lunch it was last read out for: the next sheet shows the same note, which is no news. */
let told: string | null = null;

export default function KeptNote({ session, look }: { session: MealSession | null; look: RegionKey }) {
  const lunch = session?.windowKey ?? null;
  const kept = session !== null && isKept(session);
  useEffect(() => {
    if (!kept) {
      if (told === lunch) told = null;
    } else if (told !== lunch) {
      told = lunch;
      AccessibilityInfo.announceForAccessibility(KEPT_NOTE); // VoiceOver does not notice new words by itself
    }
  }, [kept, lunch]);
  if (!kept) return null;
  return (
    <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={{ fontSize: 15.5, lineHeight: 21, color: look.soft }} testID="kept-note">
      {KEPT_NOTE}
    </Txt>
  );
}
