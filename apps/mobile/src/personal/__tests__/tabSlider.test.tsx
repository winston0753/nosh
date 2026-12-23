/** The tab control draws its pill on the current tab, with or without measurements. */

import React from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { TabSlider } from '../components/TabSlider';

// Only what the control uses (Reanimated's own mock does not load here).  Styles are
// worked out once, at render, and nothing moves.
jest.mock('react-native-reanimated', () => {
  const { Text, View } = jest.requireActual('react-native');
  const { useState } = jest.requireActual('react');
  const holding = (value: unknown) => ({ get: () => value, set: () => undefined });
  return {
    __esModule: true,
    default: { Text, View },
    useAnimatedStyle: (style: () => object) => style(),
    useDerivedValue: (work: () => unknown) => holding(work()),
    useFrameCallback: () => undefined,
    useReducedMotion: () => false,
    useSharedValue: (first: unknown) => useState(() => holding(first))[0],
  };
});

const LABELS = ['Map', 'Today', 'You'];

function Slider({ at, onSelect }: { at: number; onSelect: () => void }) {
  return <TabSlider labels={LABELS} tab={useSharedValue(at)} selected={at} onSelect={onSelect} />;
}

async function render(at: number, onSelect = jest.fn()): Promise<ReactTestRenderer> {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(<Slider at={at} onSelect={onSelect} />);
  });
  return r as ReactTestRenderer;
}

const host = (r: ReactTestRenderer, id: string) =>
  r.root.find((n) => n.props.testID === id && typeof n.type === 'string');
const styleOf = (n: ReactTestInstance) => StyleSheet.flatten(n.props.style as ViewStyle) as ViewStyle;

describe('TabSlider', () => {
  // No onLayout event is ever sent here: that is the case that used to hide the pill on a phone.
  it.each([0, 1, 2])('draws a full, visible pill on tab %d before anything is measured', async (at) => {
    const r = await render(at);
    const pill = styleOf(host(r, 'tab-pill'));
    const bar = styleOf(host(r, 'tab-bar'));

    expect(pill.width).toBeCloseTo(84);
    expect(pill.height).toBe(44);
    expect(pill.transform).toEqual([{ translateX: 3 + 84 * at }]);
    expect(pill.opacity ?? 1).toBe(1);
    expect(pill.backgroundColor).toBeTruthy();
    expect(pill.backgroundColor).not.toBe(bar.backgroundColor);
    expect(bar.borderWidth).toBeGreaterThan(0);
    expect(bar.borderColor).not.toBe(bar.backgroundColor);
  });

  it('grows every tab and the pill together once large words are measured', async () => {
    const r = await render(2);
    const measured = r.root.findAll((n) => typeof n.type === 'string' && n.props.onLayout !== undefined);
    expect(measured).toHaveLength(3);
    await act(async () => {
      measured.forEach((n, i) => {
        (n.props.onLayout as (e: object) => void)({ nativeEvent: { layout: { width: [51, 74, 46][i] } } });
      });
    });
    const pill = styleOf(host(r, 'tab-pill'));
    expect(pill.width).toBeCloseTo(94);
    expect(pill.transform).toEqual([{ translateX: 3 + 94 * 2 }]);
  });

  it('draws the pill below the words', async () => {
    const children = host(await render(0), 'tab-bar').props.children as React.ReactElement<{ testID?: string }>[];
    expect(children[0].props.testID).toBe('tab-pill');
  });

  it.each([0, 1, 2])('shows only word %d in light text, over dark text that is always there', async (at) => {
    const r = await render(at);
    const barColor = styleOf(host(r, 'tab-bar')).backgroundColor;
    const words = r.root.findAll((n) => typeof n.type === 'string' && LABELS.includes(n.props.children as string));
    const light = words.filter((n) => (styleOf(n) as { color: string }).color === barColor);
    expect(words).toHaveLength(6);
    expect(light.map((n) => n.props.children)).toEqual(LABELS);
    const layers = r.root.findAll((n) => typeof n.type === 'string' && styleOf(n)?.opacity !== undefined);
    expect(layers.map((n) => styleOf(n).opacity)).toEqual([0, 1, 2].map((i) => (i === at ? 1 : 0)));
  });

  it('selects a tab when its word is tapped', async () => {
    const onSelect = jest.fn();
    const r = await render(0, onSelect);
    const today = r.root.findAll((n) => n.props.accessibilityLabel === 'Today' && n.props.onPress !== undefined)[0];
    await act(async () => today.props.onPress?.());
    expect(onSelect).toHaveBeenCalledWith(1);
  });
});
