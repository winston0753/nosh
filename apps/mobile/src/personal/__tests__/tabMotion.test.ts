import { AT_REST, coverAt, equalTabs, pillAt, squishAt, stepFeel, tabWidth, type Feel } from '../mapTest/tabMotion';

/** Three equal tabs, 258 pt with the space around them. */
const TABS = equalTabs(3, 84, 3);
const width = (s: { left: number; right: number }) => s.right - s.left;

/** Plays tab positions, one per frame, and returns the feel after each. */
function play(positions: number[], ms: number, from: Feel = AT_REST): Feel[] {
  let feel = from;
  return positions.slice(1).map((tab, i) => (feel = stepFeel(feel, positions[i], tab, ms)));
}
/** A release from halfway that eases out to `to` in 380 ms, then rests for `rest` ms. */
function release(from: number, to: number, ms: number, rest: number): number[] {
  return Array.from({ length: Math.ceil((380 + rest) / ms) + 1 }, (_, i) => {
    const u = Math.min(1, (i * ms) / 380);
    return to + (from - to) * Math.pow(1 - u, 3);
  });
}

describe('tabWidth', () => {
  it('is 84 before measuring and for words at the normal text size', () => {
    expect(tabWidth([0, 0, 0])).toBe(84);
    expect(tabWidth([32, 46.3, 29])).toBe(84);
  });

  it('grows for every tab when the widest word needs it', () => {
    expect(tabWidth([48, 70.2, 44])).toBe(91);
  });
});

describe('equalTabs', () => {
  it('puts the tabs side by side after the inset', () => {
    expect(TABS).toEqual([
      { left: 3, right: 87 },
      { left: 87, right: 171 },
      { left: 171, right: 255 },
    ]);
  });
});

describe('coverAt', () => {
  it('is 1 for the word under a resting pill and 0 for the others', () => {
    [0, 1, 2].forEach((at) => {
      const pill = pillAt(TABS, at, AT_REST, false);
      expect(TABS.map((box) => coverAt(pill, box, 46))).toEqual([0, 1, 2].map((i) => (i === at ? 1 : 0)));
    });
  });

  it('follows the pill onto a word without a jump', () => {
    let last = 0;
    for (let t = 0; t <= 1; t += 0.01) {
      const cover = coverAt(pillAt(TABS, t, AT_REST, false), TABS[1], 46);
      expect(cover).toBeGreaterThanOrEqual(last);
      expect(cover - last).toBeLessThan(0.08);
      last = cover;
    }
    expect(last).toBe(1);
  });

  it('is half when the pill reaches the middle of the word', () => {
    expect(coverAt({ left: 3, right: 129 }, TABS[1], 46)).toBeCloseTo(0.5);
  });
});

describe('pillAt', () => {
  it.each([true, false])('sits exactly on each word at rest (plain %s)', (plain) => {
    TABS.forEach((span, i) => {
      const pill = pillAt(TABS, i, AT_REST, plain);
      expect(pill.left).toBeCloseTo(span.left);
      expect(pill.right).toBeCloseTo(span.right);
    });
  });

  it('moves both edges forward all the way across, without a jump', () => {
    let last = pillAt(TABS, 0, AT_REST, false);
    for (let t = 0.01; t <= 2; t += 0.01) {
      const pill = pillAt(TABS, t, AT_REST, false);
      expect(pill.left).toBeGreaterThanOrEqual(last.left);
      expect(pill.right).toBeGreaterThanOrEqual(last.right);
      expect(pill.right - last.right).toBeLessThan(3);
      expect(pill.left - last.left).toBeLessThan(3);
      last = pill;
    }
  });

  it('stretches halfway, and more when moving fast', () => {
    const middle = pillAt(TABS, 0.5, AT_REST, false);
    expect(width(middle)).toBeGreaterThan((width(TABS[0]) + width(TABS[1])) / 2 + 30);
    expect(pillAt(TABS, 0.5, { ...AT_REST, pace: 1 }, false).left).toBeLessThan(middle.left);
    expect(pillAt(TABS, 0.5, { ...AT_REST, pace: -1 }, false).right).toBeGreaterThan(middle.right);
  });

  it('only slides, one tab wide, with Reduce Motion', () => {
    const pill = pillAt(TABS, 0.5, { ...AT_REST, pace: 1, knock: 1 }, true);
    expect(pill).toEqual({ left: 45, right: 129 });
  });

  it('stays inside the bar and is pressed against its end when pulled past it', () => {
    for (const pace of [-1, 0, 1]) {
      for (const knock of [-1, 0, 1]) {
        for (let t = -0.08; t <= 2.08; t += 0.02) {
          const pill = pillAt(TABS, t, { ...AT_REST, pace, knock }, false);
          expect(pill.left).toBeGreaterThanOrEqual(3);
          expect(pill.right).toBeLessThanOrEqual(255);
          // Never narrower than its round ends.
          expect(width(pill)).toBeGreaterThan(44);
        }
      }
    }
    expect(width(pillAt(TABS, -0.08, AT_REST, false))).toBeCloseTo(84 - 8);
    expect(width(pillAt(TABS, 2.08, AT_REST, false))).toBeCloseTo(84 - 8);
  });
});

describe('squishAt', () => {
  it('leaves words alone at rest, and with Reduce Motion', () => {
    for (const index of [0, 1, 2]) {
      for (const tab of [0, 1, 2]) {
        const { scaleX, scaleY, shift } = squishAt(index, tab, AT_REST, false);
        expect([scaleX, scaleY, shift].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([1, 1, 0]);
      }
    }
    const still = { scaleX: 1, scaleY: 1, shift: 0 };
    expect(squishAt(0, 0.5, { ...AT_REST, pace: 1, knock: 1 }, true)).toEqual(still);
    expect(squishAt(2, 0.5, { ...AT_REST, pace: 1 }, false)).toEqual(still);
  });

  it('squashes a word to 0.86 halfway, a little more when fast, never past 0.83', () => {
    expect(squishAt(0, 0.5, AT_REST, false).scaleX).toBeCloseTo(0.86);
    expect(squishAt(1, 0.5, AT_REST, false).scaleX).toBeCloseTo(0.86);
    expect(squishAt(1, 0.5, AT_REST, false).scaleY).toBeGreaterThan(1);
    const fast = squishAt(1, 0.5, { ...AT_REST, pace: 1, knock: 1 }, false);
    expect(fast.scaleX).toBeLessThan(0.86);
    expect(fast.scaleX).toBeGreaterThan(0.83);
  });

  it('shifts the word the way the pill moves', () => {
    expect(squishAt(1, 0.5, { ...AT_REST, pace: 1 }, false).shift).toBeGreaterThan(0);
    expect(squishAt(1, 0.5, { ...AT_REST, pace: -1 }, false).shift).toBeLessThan(0);
  });
});

describe('stepFeel', () => {
  it.each([1000 / 60, 1000 / 120])('knocks once on arrival, then rests within 0.3 s (%d ms frames)', (ms) => {
    const feels = play(release(0.5, 1, ms, 300), ms);
    const peak = Math.max(...feels.map((f) => f.knock));
    expect(peak).toBeGreaterThan(0.7);
    expect(peak).toBeLessThan(1.1);
    expect(feels.at(-1)).toEqual(AT_REST);
  });

  it('knocks the other way when arriving from the right', () => {
    const feels = play(release(1.5, 1, 16, 0), 16);
    expect(Math.min(...feels.map((f) => f.knock))).toBeLessThan(-0.7);
  });

  it('does not knock when passing through a tab, or after a small nudge', () => {
    const through = Array.from({ length: 30 }, (_, i) => i * 0.05);
    expect(play(through, 16).every((f) => f.knock === 0)).toBe(true);
    expect(play([1, 1.05, 1.1, 1.05, 1, 1], 16).every((f) => f.knock === 0)).toBe(true);
  });

  it('ignores a frame with no time and survives a long stall', () => {
    expect(stepFeel(AT_REST, 0, 0.5, 0)).toBe(AT_REST);
    const after = stepFeel({ pace: 1, knock: 1, knockSpeed: 50, away: true }, 0.5, 1, 2000);
    expect(Math.abs(after.knock)).toBeLessThan(2);
    expect(Math.abs(after.pace)).toBeLessThanOrEqual(1);
  });
});
