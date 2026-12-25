/** After Not today the painting is pale, and nothing of the map may show through it. */

import React from 'react';
import { StyleSheet, type ImageStyle } from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import Hero from '../home/Hero';
import type { Camera } from '../map/camera';
import { REGION_KEY } from '../taste/theme';

jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);

const LOOK = REGION_KEY.Broth;

function Pick({ dishId, faded }: { dishId: number; faded: boolean }) {
  const camera: SharedValue<Camera> = useSharedValue({ x: 560, y: 800, s: 1 });
  const motion = { camera, tab: useSharedValue(1), hop: useSharedValue(0), from: useSharedValue(0), to: useSharedValue(0) };
  return (
    <Hero
      screen={{ w: 393, h: 852, top: 120, mapBottom: 654, youTop: 256 }}
      motion={motion}
      index={0}
      stop={{ dishId, region: 'Broth', x: 560, y: 800, road: null }}
      name="A dish"
      look={LOOK}
      sticker={null}
      pinned={false}
      faded={faded}
      covered={false}
    />
  );
}

function draw(dishId: number, faded: boolean): ReactTestRenderer {
  let r!: ReactTestRenderer;
  act(() => {
    r = create(<Pick dishId={dishId} faded={faded} />);
  });
  return r;
}

const backings = (r: ReactTestRenderer) => r.root.findAll((n) => n.props.testID === 'hero-backing' && typeof n.type === 'string');

describe('a faded pick', () => {
  it('has its painting and shadow backed in the flood’s color', () => {
    const found = backings(draw(2, true));
    expect(found).toHaveLength(2);
    for (const b of found) {
      const style = StyleSheet.flatten(b.props.style as ImageStyle);
      expect(style?.tintColor).toBe(LOOK.flood);
      expect(style?.opacity).toBeUndefined();
    }
  });

  it('has a backing for a dish with no painting too', () => {
    const found = backings(draw(-1, true));
    expect(found).toHaveLength(2);
    const colors = found.map((b) => JSON.stringify(b.findAll(() => true).map((n) => n.props.style)));
    for (const c of colors) expect(c).toContain(LOOK.flood);
  });

  it('has none while the pick is still open', () => {
    expect(backings(draw(2, false))).toHaveLength(0);
  });
});
