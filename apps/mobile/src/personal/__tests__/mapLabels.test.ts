/** The names on the map keep clear of each other. */

import { SPOTS } from '../map/atlas';
import { labelHeight, labelRooms, LABEL_PAD, LABEL_TOP, TOWN_RADIUS, wrapName } from '../map/labels';

const measure = (t: string) => t.length * 7;

describe('names on the map', () => {
  it.each([0.33, 0.3])('never overlap one another, at %f label points per map unit', (scale) => {
    const rooms = labelRooms(SPOTS, scale, 200);
    const boxes = SPOTS.map((s, i) => {
      const top = (s.y + TOWN_RADIUS) * scale + LABEL_TOP;
      const half = rooms[i].width / 2 + LABEL_PAD;
      return { l: s.x * scale - half, r: s.x * scale + half, t: top, b: top + labelHeight(rooms[i].lines) };
    });
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).toBe(false)),
    );
  });

  it('wrap between words, and are cut only when they must be', () => {
    expect(wrapName('Pho bo', 2, 60, measure)).toEqual(['Pho bo']);
    expect(wrapName('Scallion oil noodles', 2, 84, measure)).toEqual(['Scallion oil', 'noodles']);
    expect(wrapName('Salted fish and chicken fried rice', 2, 84, measure)).toEqual(['Salted fish', 'and chicken…']);
    expect(wrapName('Hiyashichukasoba', 2, 56, measure)).toEqual(['Hiyashi…']);
    expect(wrapName('Beef chow fun', 1, 70, measure)).toEqual(['Beef chow…']);
  });
});
