/** Text in the taste map fonts: Bricolage Grotesque for big words, Hanken Grotesk for the rest. */

import React from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { useTasteFonts } from '../fonts';

export type Weight = 'regular' | 'medium' | 'semibold' | 'bold' | 'display';

const FALLBACK: Record<Weight, TextStyle['fontWeight']> = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  display: '800',
};

/** The font for one weight; the system font in the same weight until ours have loaded. */
export function useFace(weight: Weight): TextStyle {
  const fonts = useTasteFonts();
  // Never both: iOS would look for a bolder cut of a font that has only one.
  return fonts ? { fontFamily: fonts[weight] } : { fontWeight: FALLBACK[weight] };
}

export default function Txt({ w = 'medium', style, ...rest }: TextProps & { w?: Weight }) {
  const face = useFace(w);
  return <Text {...rest} style={[style, face]} />;
}
