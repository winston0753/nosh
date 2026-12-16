/**
 * Young Serif for dish names on the Today screen.  The font loads in the
 * personal layout; until it has loaded (and in tests) text falls back to the
 * system font, so nothing waits on it.
 */

import { YoungSerif_400Regular, useFonts } from '@expo-google-fonts/young-serif';
import React, { createContext, useContext, type ReactNode } from 'react';

export const SERIF_FAMILY = 'YoungSerif_400Regular';

const SerifContext = createContext<string | undefined>(undefined);

export function SerifFontProvider({ children }: { children: ReactNode }) {
  const [loaded] = useFonts({ YoungSerif_400Regular });
  return <SerifContext.Provider value={loaded ? SERIF_FAMILY : undefined}>{children}</SerifContext.Provider>;
}

/** The serif family name once loaded, else undefined (use the system font). */
export function useSerif(): string | undefined {
  return useContext(SerifContext);
}
