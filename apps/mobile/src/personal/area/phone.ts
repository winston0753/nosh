/**
 * Asks the phone where it is, only while the app is open, and turns the answer
 * into the name of an area.  The coordinates never leave this file: they are not
 * kept, logged or sent (D069).
 */

import * as Location from 'expo-location';
import { placeAt, type Area, type Placed } from './areas';

export type Found = ({ kind: 'found' } & Placed) | { kind: 'denied' | 'unknown' | 'rough' };

const TIMEOUT_MS = 12_000;
/** With Precise Location off, iOS is kilometers out: too far to name an area. */
const ROUGH_M = 2000;
/** A position this fresh and this exact saves turning the GPS on. */
const FRESH = { maxAge: 5 * 60_000, requiredAccuracy: 500 };

/** `ask`: may show the iOS permission question.  Without it, a phone that was never asked counts as denied. */
export async function findArea(ready: readonly Area[], ask: boolean): Promise<Found> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let allowed = await Location.getForegroundPermissionsAsync();
    if (!allowed.granted && ask && allowed.canAskAgain) allowed = await Location.requestForegroundPermissionsAsync();
    if (!allowed.granted) return { kind: 'denied' };
    const position =
      (await Location.getLastKnownPositionAsync(FRESH)) ??
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((done) => {
          timer = setTimeout(() => done(null), TIMEOUT_MS);
        }),
      ]));
    if (!position) return { kind: 'unknown' };
    if ((position.coords.accuracy ?? 0) > ROUGH_M) return { kind: 'rough' };
    return { kind: 'found', ...placeAt(position.coords, ready) };
  } catch {
    return { kind: 'unknown' }; // location services off, or no fix.  Nothing about it is logged.
  } finally {
    clearTimeout(timer);
  }
}
