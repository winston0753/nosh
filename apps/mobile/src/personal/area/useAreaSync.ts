/** While "Use my location" is on, checks the area at launch and each time the app comes back to the front. */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { usePersonal } from '../PersonalProvider';
import { findArea } from './phone';

export function useAreaSync(): void {
  const { ready, settings, locateArea } = usePersonal();
  const { follow } = settings.area;
  const latest = useRef(locateArea);
  useEffect(() => {
    latest.current = locateArea;
  });

  useEffect(() => {
    if (!ready || !follow) return;
    // Not saved, or no answer: the area stays as it was until the next time.
    const look = () => latest.current((areas, places) => findArea(areas, places, false)).catch(() => undefined);
    look();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') look();
    });
    return () => sub.remove();
  }, [ready, follow]);
}
