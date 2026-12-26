/**
 * The personal app's fonts.  They ship inside the app and load in the personal
 * layout; until they have loaded (and in tests) text falls back to the system
 * font, so nothing waits on them.
 *
 * - Bricolage Grotesque (big words): one cut, weight 800 at the optical size for
 *   headlines, made from the variable font.  The ready-made package only has the
 *   cut for small text, which is wider and plainer.
 * - Hanken Grotesk (everything else): each weight imported by its own path, so
 *   the other weights stay out of the app.
 * - Young Serif: the old lunch ticket and the map test, until they are removed.
 */

import { HankenGrotesk_400Regular } from '@expo-google-fonts/hanken-grotesk/400Regular';
import { HankenGrotesk_500Medium } from '@expo-google-fonts/hanken-grotesk/500Medium';
import { HankenGrotesk_600SemiBold } from '@expo-google-fonts/hanken-grotesk/600SemiBold';
import { HankenGrotesk_700Bold } from '@expo-google-fonts/hanken-grotesk/700Bold';
import { YoungSerif_400Regular } from '@expo-google-fonts/young-serif';
import { useFonts } from 'expo-font';
import React, { createContext, useContext, type ReactNode } from 'react';

export const SERIF_FAMILY = 'YoungSerif_400Regular';

const TASTE_FONTS = {
  regular: 'HankenGrotesk_400Regular',
  medium: 'HankenGrotesk_500Medium',
  semibold: 'HankenGrotesk_600SemiBold',
  bold: 'HankenGrotesk_700Bold',
  display: 'BricolageGrotesque-ExtraBold',
} as const;

const SerifContext = createContext<string | undefined>(undefined);
const TasteContext = createContext<typeof TASTE_FONTS | undefined>(undefined);

export function PersonalFontProvider({ children }: { children: ReactNode }) {
  // Two calls, so a fault in one set cannot hold back the other.
  const [serif] = useFonts({ YoungSerif_400Regular });
  const [taste] = useFonts({
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
    HankenGrotesk_700Bold,
    'BricolageGrotesque-ExtraBold': require('../../assets/fonts/BricolageGrotesque-ExtraBold.ttf'),
  });
  return (
    <SerifContext.Provider value={serif ? SERIF_FAMILY : undefined}>
      <TasteContext.Provider value={taste ? TASTE_FONTS : undefined}>{children}</TasteContext.Provider>
    </SerifContext.Provider>
  );
}

/** The serif family name once loaded, else undefined (use the system font). */
export function useSerif(): string | undefined {
  return useContext(SerifContext);
}

/** The taste map font names once loaded, else undefined. */
export function useTasteFonts(): typeof TASTE_FONTS | undefined {
  return useContext(TasteContext);
}
