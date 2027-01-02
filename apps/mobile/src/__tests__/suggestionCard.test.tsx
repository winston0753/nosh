/**
 * The restaurant card: no distance when the server sends none (D079).
 */

import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Proposal } from '../api/types';
import SuggestionCard from '../components/SuggestionCard';

const PROPOSAL: Proposal = {
  id: 'p1',
  place_id: 'r1',
  place_name: 'Invented Noodles',
  cuisine_name: 'Japanese',
  distance_meters: null,
  address: '1 Example St',
  reason_codes: ['new_to_you'],
  sequence_number: 1,
  total_score: 0.5,
  score_components: {},
};

async function textsOf(proposal: Proposal): Promise<string[]> {
  let renderer: ReactTestRenderer;
  await act(async () => {
    renderer = create(<SuggestionCard proposal={proposal} />);
  });
  const texts = renderer!.root
    .findAllByType(Text)
    .map((node) => [node.props.children].flat().join(''));
  await act(async () => renderer!.unmount());
  return texts;
}

test('without a distance the card shows the cuisine alone', async () => {
  expect(await textsOf(PROPOSAL)).toEqual([
    'Invented Noodles',
    'Japanese',
    '1 Example St',
    'New to you',
  ]);
});

test('without a cuisine either, the line is left out', async () => {
  expect(await textsOf({ ...PROPOSAL, cuisine_name: '' })).toEqual([
    'Invented Noodles',
    '1 Example St',
    'New to you',
  ]);
});

test('a distance from an older server is still shown', async () => {
  expect(await textsOf({ ...PROPOSAL, distance_meters: 1234 })).toContain('Japanese · 1.2 km away');
});
