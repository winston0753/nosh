/**
 * Asks the phone where it is, only while the app is open, and turns the answer
 * into the name of an area and the distance to each restaurant.  The coordinates
 * are never saved, logged or sent (D069, D070).  An exact position stays in memory
 * next to the distances, for picks from the server's list of restaurants (D073).
 */

import * as Location from 'expo-location';
import type { Restaurant } from '../types';
import { placeAt, type Area, type Placed, type Point } from './areas';
import { distancesFrom, type Distances } from './nearby';

export type Found =
  /** `distances` is null when the position is good enough for an area, but not for a walk. */
  | ({ kind: 'found'; distances: Distances | null; /** Only with `distances`. */ position?: Point } & Placed)
  | { kind: 'denied' | 'unknown' | 'rough' };

export type FindArea = (ready: readonly Area[], restaurants: readonly Restaurant[]) => Promise<Found>;

const TIMEOUT_MS = 12_000;
/** With Precise Location off, iOS is kilometers out: too far to name an area. */
const ROUGH_M = 2000;
/** Less exact than this, a walking time would be a guess. */
const EXACT_M = 200;
/** A position this fresh and this exact saves turning the GPS on. */
const FRESH = { maxAge: 2 * 60_000, requiredAccuracy: EXACT_M };
/** Good enough to name the area, when the GPS brings nothing better. */
const USABLE = { maxAge: 5 * 60_000, requiredAccuracy: 500 };

/** `ask`: may show the iOS permission question.  Without it, a phone that was never asked counts as denied. */
export async function findArea(ready: readonly Area[], restaurants: readonly Restaurant[], ask: boolean): Promise<Found> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let allowed = await Location.getForegroundPermissionsAsync();
    if (!allowed.granted && ask && allowed.canAskAgain) allowed = await Location.requestForegroundPermissionsAsync();
    if (!allowed.granted) return { kind: 'denied' };
    const fresh =
      (await Location.getLastKnownPositionAsync(FRESH)) ??
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
        new Promise<null>((done) => {
          timer = setTimeout(() => done(null), TIMEOUT_MS);
        }),
      ]));
    const accuracy = fresh?.coords.accuracy ?? Infinity;
    if (fresh && accuracy <= EXACT_M) {
      const { latitude, longitude } = fresh.coords;
      return { kind: 'found', ...placeAt(fresh.coords, ready), distances: distancesFrom(fresh.coords, restaurants), position: { latitude, longitude } };
    }
    const older = accuracy > USABLE.requiredAccuracy ? await Location.getLastKnownPositionAsync(USABLE) : null;
    const position = older ?? fresh;
    if (!position) return { kind: 'unknown' };
    if ((position.coords.accuracy ?? 0) > ROUGH_M) return { kind: 'rough' };
    return { kind: 'found', ...placeAt(position.coords, ready), distances: null };
  } catch {
    return { kind: 'unknown' }; // location services off, or no fix.  Nothing about it is logged.
  } finally {
    clearTimeout(timer);
  }
}
