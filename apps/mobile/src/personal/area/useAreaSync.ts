/** While "Use my location" is on, checks the area at launch and each time the app comes back to the front. */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { usePersonal } from '../PersonalProvider';
import { reminderEpoch } from '../reminderQueue';
import { findArea } from './phone';

export function useAreaSync(): void {
  const { ready, settings, readyAreas, applyPlace } = usePersonal();
  const { follow } = settings.area;
  const latest = useRef({ readyAreas, applyPlace });
  useEffect(() => {
    latest.current = { readyAreas, applyPlace };
  });

  useEffect(() => {
    if (!ready || !follow) return;
    let on = true;
    let looking = false;
    const look = async () => {
      if (looking) return;
      looking = true;
      const epoch = reminderEpoch();
      const found = await findArea(latest.current.readyAreas, false);
      looking = false;
      // Turned off, an area picked by hand, or everything erased meanwhile: the answer is out of date.
      if (on && epoch === reminderEpoch() && found.kind === 'found') await latest.current.applyPlace(found).catch(() => undefined);
    };
    look();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') look();
    });
    return () => {
      on = false;
      sub.remove();
    };
  }, [ready, follow]);
}
