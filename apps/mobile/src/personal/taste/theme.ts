/** The taste map look (approved mockup "D1"): colors, region keys and text sizes. */

import type { RegionName } from '../map/regions';

export const ORANGE = '#ff5a1f';
export const INK = '#2a1f17';
export const SOFT = '#6b5a4b';
export const CREAM = '#fbf6ec';
export const SHEET = '#fffaf2';
export const RULE = '#ece0ce';
/** Small red words, such as Erase: orange is too pale for them. */
export const RED_TEXT = '#a82a14';

/** The calm map: region fill, words on it, and the shadow under a town. */
export const REGION_FILL: Record<RegionName, { fill: string; pale: string; ink: string; pool: string }> = {
  'Bright and sour': { fill: '#cfe272', pale: '#e9edc6', ink: '#3a470c', pool: '#93b52b' },
  'Curry and comfort': { fill: '#ffd45c', pale: '#fbe9bd', ink: '#573a04', pool: '#e2a01a' },
  Broth: { fill: '#7fcad3', pale: '#cfe5e4', ink: '#0a404b', pool: '#2f8d9b' },
  'Char and grill': { fill: '#efbd84', pale: '#f5e2cb', ink: '#623410', pool: '#cf8548' },
  'Chile and salsa': { fill: '#f59c7b', pale: '#f3dccd', ink: '#6e1f0c', pool: '#d9562f' },
};

/** Today: a region's color floods the screen and the sheet is re-colored to match. */
export interface RegionKey {
  flood: string;
  /** Words on the flood. */
  on: string;
  /** The flat shadow behind a painting. */
  shadow: string;
  sheet: string;
  ink: string;
  soft: string;
  bar: string;
  onBar: string;
  /** The part of the bar the thumb has passed. */
  barFill: string;
  sticker: string;
  onSticker: string;
  ring: string;
}

export const REGION_KEY: Record<RegionName, RegionKey> = {
  'Bright and sour': {
    flood: '#bcd93c', on: '#26300a', shadow: '#86a516', sheet: '#f2f8d3', ink: '#26300a', soft: '#515c1c',
    bar: '#36450b', onBar: '#e9ff86', barFill: '#566d12', sticker: ORANGE, onSticker: '#ffffff', ring: '#ffffff',
  },
  Broth: {
    flood: '#0a7688', on: '#ffffff', shadow: '#054a57', sheet: '#daf1f4', ink: '#04303a', soft: '#2a5963',
    bar: '#075767', onBar: '#ffffff', barFill: '#043b46', sticker: ORANGE, onSticker: '#ffffff', ring: '#000000',
  },
  'Chile and salsa': {
    flood: '#cd3e20', on: '#ffffff', shadow: '#8a230d', sheet: '#ffe7dc', ink: '#481206', soft: '#7a4030',
    bar: '#a82c12', onBar: '#ffffff', barFill: '#74190a', sticker: '#ffc42e', onSticker: INK, ring: '#000000',
  },
  'Curry and comfort': {
    flood: '#ffc42e', on: '#3d2803', shadow: '#cf930f', sheet: '#fff1c4', ink: '#3d2803', soft: '#6b4e16',
    bar: '#573a04', onBar: '#ffe08a', barFill: '#3d2803', sticker: ORANGE, onSticker: '#ffffff', ring: '#ffffff',
  },
  // Not in the mockup, which had no pick from here: built the same way from the region's own colors.
  'Char and grill': {
    flood: '#e0a060', on: '#3a1d08', shadow: '#a9682c', sheet: '#fbe9d5', ink: '#3a1d08', soft: '#6b4324',
    bar: '#5c3010', onBar: '#ffe0bb', barFill: '#3a1d08', sticker: ORANGE, onSticker: '#ffffff', ring: '#ffffff',
  },
};

/** Today with no pick on screen: the calm map behind a cream sheet. */
export const CALM_KEY: RegionKey = {
  ...REGION_KEY['Char and grill'],
  flood: REGION_FILL['Char and grill'].fill, on: INK, sheet: SHEET, ink: INK, soft: SOFT, bar: INK, onBar: CREAM, barFill: '#000000',
};

/** Large text settings may grow words this much on screens that cannot scroll. */
export const MAX_TEXT_SCALE = 1.15;
