/** Today's map, worked out after the first frame so that it never delays the pick. */

import { useEffect, useMemo, useState } from 'react';
import { buildAtlas, type Atlas } from '../map/atlas';
import { mapHistory, selectDayMap } from '../map/mapDay';
import { REGION_NAMES, type RegionName } from '../map/regions';
import { dayRoads, dayTowns, type Road, type Town } from '../map/roads';
import { usePersonal } from '../PersonalProvider';

export interface DayMap {
  towns: Town[];
  roads: Road[];
  /** Regions the user has eaten in. */
  tasted: ReadonlySet<RegionName>;
  toTry: Readonly<Record<RegionName, number>>;
}

export function useDayMap(picks: readonly number[]): DayMap | null {
  const { data, settings, events, lunch, mapSet, saveMapSet } = usePersonal();
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  useEffect(() => {
    if (!data.ok) return;
    const pilot = data.data;
    const later = setTimeout(() => setAtlas(buildAtlas(pilot)), 60);
    return () => clearTimeout(later);
  }, [data]);

  const history = useMemo(() => mapHistory(events, settings.seeds), [events, settings.seeds]);
  // The deck is a new array at every render; its content rarely changes.
  const pickKey = picks.join(',');
  const set = useMemo(
    () => (atlas ? selectDayMap(atlas, history, pickKey ? pickKey.split(',').map(Number) : [], lunch.key, mapSet) : null),
    [atlas, history, pickKey, lunch.key, mapSet],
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
    return { towns, roads: dayRoads(atlas, towns), tasted: new Set(tried.map((p) => p.region)), toTry };
  }, [atlas, set, history, pickKey]);
}
