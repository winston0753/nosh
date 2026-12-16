/** Dish pictures: bundled picture when one exists, flag placeholder otherwise. */

import React from 'react';
import { Image, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import DishVisual from '../components/DishVisual';
import { dishImage, dishImages } from '../dishImages';

// The app has no Node typings; declare just what this test reads.
declare const __dirname: string;
const fs = jest.requireActual<{ readdirSync(dir: string): string[] }>('fs');
const path = jest.requireActual<{ join(...parts: string[]): string }>('path');

const ASSETS = path.join(__dirname, '..', '..', '..', 'assets', 'dishes');
const fileIds = fs
  .readdirSync(ASSETS)
  .filter((f) => /^\d+\.jpg$/.test(f))
  .map((f) => Number(f.slice(0, -4)))
  .sort((a, b) => a - b);

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(el);
  });
  return r as ReactTestRenderer;
}

const visual = (r: ReactTestRenderer) => r.root.find((n) => n.props.testID === 'dish-visual' && typeof n.type !== 'string');

describe('dish picture map', () => {
  it('has exactly one entry per picture in assets/dishes', () => {
    expect(fileIds.length).toBeGreaterThan(0);
    expect(Object.keys(dishImages).map(Number).sort((a, b) => a - b)).toEqual(fileIds);
  });

  it('looks up known ids only', () => {
    expect(dishImage(fileIds[0])).toBeDefined();
    expect(dishImage(-1)).toBeUndefined();
    expect(dishImage(null)).toBeUndefined();
    expect(dishImage(undefined)).toBeUndefined();
  });
});

describe('DishVisual', () => {
  it('shows the picture when the dish has one, large and small', async () => {
    for (const size of ['large', 'small'] as const) {
      const r = await render(<DishVisual dishId={fileIds[0]} name="Test dish" country="Japan" size={size} />);
      const v = visual(r);
      expect(v.type).toBe(Image);
      expect(v.props.accessibilityLabel).toBe('Test dish, from Japan');
      expect(v.props.accessibilityRole).toBe('image');
      expect(r.root.findAllByType(Text)).toHaveLength(0);
      await act(async () => r.unmount());
    }
  });

  it('falls back to the flag card for an unknown or missing id', async () => {
    for (const dishId of [-1, null]) {
      const r = await render(<DishVisual dishId={dishId} name="Mystery" country="Japan" role="main" />);
      expect(r.root.findAllByType(Image)).toHaveLength(0);
      expect(visual(r).props.accessibilityLabel).toBe('Mystery, from Japan');
      const texts = r.root.findAllByType(Text).map((t) => t.props.children);
      expect(texts).toEqual(['🇯🇵', 'Japan · main']);
      await act(async () => r.unmount());
    }
  });
});
