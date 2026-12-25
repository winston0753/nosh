/** Today's map, worked out after the first frame so that it never delays the pick. */

import { useEffect, useMemo, useState } from 'react';
import { buildAtlas, type Atlas } from '../map/atlas';
import { mapHistory, selectDayMap } from '../map/mapDay';
import { REGION_NAMES, type RegionName } from '../map/regions';
import { dayRoads, dayTowns, type Road, type Town } from '../map/roads';
import { usePersonal } from '../PersonalProvider';

export interface DayMap {
  atlas: Atlas;
  towns: Town[];
  roads: Road[];
  /** Regions the user has eaten in. */
  tasted: ReadonlySet<RegionName>;
  toTry: Readonly<Record<RegionName, number>>;
}

/** Every dish's place on the map; null for a moment after opening. */
export function useAtlas(): Atlas | null {
  const { data } = usePersonal();
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  useEffect(() => {
    if (!data.ok) return;
    const pilot = data.data;
    const later = setTimeout(() => setAtlas(buildAtlas(pilot)), 60);
    return () => clearTimeout(later);
  }, [data]);
  return atlas;
}

/**
 * `justEaten` is a dish logged a moment ago, which must be on the map at once.
 * `waiting`: today's picks are not known yet, and the day's map is chosen around them.
 * Until then only a map already chosen for this lunch is shown.
 */
export function useDayMap(picks: readonly number[], justEaten: number | null = null, waiting = false): DayMap | null {
  const { settings, events, lunch, mapSet, saveMapSet } = usePersonal();
  const atlas = useAtlas();

  const history = useMemo(() => mapHistory(events, settings.seeds), [events, settings.seeds]);
  // The deck is a new array at every render; its content rarely changes.
  const pickKey = picks.join(',');
  const set = useMemo(
    () => {
      if (!atlas) return null;
      if (waiting) return mapSet?.dayKey === lunch.key ? mapSet : null;
      return selectDayMap(atlas, history, pickKey ? pickKey.split(',').map(Number) : [], lunch.key, mapSet, justEaten);
    },
    [atlas, history, pickKey, lunch.key, mapSet, justEaten, waiting],
  );
  useEffect(() => {
    // Not after Erase, which leaves nothing on the phone.
    if (set && settings.onboarded) saveMapSet(set).catch(() => console.warn('Nosh: could not save today’s map.'));
    // Saves only a changed set, so running again is harmless.
  }, [set, settings.onboarded, saveMapSet]);

  return useMemo(() => {
    if (!atlas || !set) return null;
    const towns = dayTowns(atlas, set.towns, history, pickKey ? pickKey.split(',').map(Number) : []);
    const tried = history.tried.flatMap((id) => atlas.places.get(id) ?? []);
    const toTry = Object.fromEntries(
      REGION_NAMES.map((r) => [r, atlas.lunchCounts[r] - tried.filter((p) => p.region === r && p.lunch).length]),
    ) as Record<RegionName, number>;
    return { atlas, towns, roads: dayRoads(atlas, towns), tasted: new Set(tried.map((p) => p.region)), toTry };
  }, [atlas, set, history, pickKey]);
}
