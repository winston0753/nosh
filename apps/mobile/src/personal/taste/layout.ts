/** Where things sit on Today, from the screen size alone, so nothing waits to be measured. */

import type { Stage } from '../map/camera';

/** Height of the tab control with its outline. */
export const TAB_BAR = 53;
/** The row above the sheet: "Swipe up for …" and "Not today". */
export const ROW = 56;

export interface StageInput {
  width: number;
  height: number;
  /** Bottom of the tab control, or of the reminder pill below it. */
  top: number;
  /** Height of Today's sheet, with the home indicator's space. */
  sheet: number;
  /** The row above the sheet, when it is there. */
  row: number;
}

/**
 * The painting fills the space between the top controls and the row above the
 * sheet.  It may go under neither, so on a small iPhone it shrinks; the words never do.
 */
export function todayStage({ width, height, top, sheet, row }: StageInput): Stage {
  const bottom = height - sheet - row;
  const space = Math.max(120, bottom - top);
  // Paintings have about 9% of air above and below the dish.
  const size = Math.min(width * 0.89, space * 1.12, 420);
  return { size: Math.round(size), y: Math.round(top + space / 2) };
}
