/** The dishes to pin that match what was typed: those served in the lunch area, from the bundled data. */

import { useMemo } from 'react';
import { searchDishes } from '../data';
import { usePersonal } from '../PersonalProvider';
import type { PilotData } from '../types';
import { OFFERED } from './logic';

export interface DishSearch {
  hits: number[];
  /** Over the list. */
  heading: string;
  /** Under it, when nothing was found. */
  none: { title: string; words: string } | null;
}

export const CHECK_SPELLING = 'Check the spelling, or pin something close. Nosh works from how a dish eats, so a cousin helps just as much.';

export function useDishSearch(data: PilotData, query: string): DishSearch {
  const { area } = usePersonal();
  const hits = useMemo(() => searchDishes(data, query, [], OFFERED), [data, query]);
  const q = query.trim();
  return {
    hits,
    heading: !q ? `Dishes served in ${area.name}` : hits.length === 1 ? '1 match' : hits.length < OFFERED ? `${hits.length} matches` : `The first ${OFFERED} matches`,
    none: hits.length ? null : { title: `No “${q}” around here yet`, words: CHECK_SPELLING },
  };
}
