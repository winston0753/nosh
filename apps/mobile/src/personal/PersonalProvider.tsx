/**
 * State for personal mode: bundled data, on-device settings and the event log.
 * Everything stays on the phone; nothing here makes a network call.  `data` holds
 * only the restaurants of the lunch area, and reminders keep to it.  Today picks from
 * `nearby`, which can reach across the area's border while the phone's position is known.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { AREAS, areaById, dataIn, picksIn, readyAreas as areasWithDishes, restaurantOf, type Area, type Point } from './area/areas';
import { acrossBorder, leftBehind, placesFor, samePlace, type Distances } from './area/nearby';
import type { FindArea, Found } from './area/phone';
import type { PilotDataResult } from './data';
import {
  EventStore,
  sessionFor,
  unloveDraft,
  type ConfirmEvent,
  type ConfirmInput,
  type EventDraft,
  type KeyValueStorage,
  type NoshEvent,
} from './events';
import type { OnWay } from './checkIn';
import { withinLimits } from './limits';
import { currentLunchWindow, localDate, type LunchWindow } from './mealWindow';
import { MAP_KEY, parseDaySet, sameDaySet, type DaySet } from './map/mapDay';
import { ANNOUNCED_KEY, fireTime, firedPicks, parseAnnounced, type AnnouncedPicks } from './reminder';
import {
  EARLY_KEY,
  NOT_EARLY,
  SHOWN_KEY,
  addShown,
  bringBack,
  earlyFor,
  earlyLast,
  markEarly,
  parseEarly,
  parseShown,
  putLast,
  type EarlyPicks,
  type ShownPicks,
} from './recent';
import { bumpReminderEpoch, reminderEpoch } from './reminderQueue';
import type { Restaurant } from './types';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  loadSettings,
  saveSettings,
  type PersonalSettings,
} from './settings';

export interface PersonalContextValue {
  data: PilotDataResult;
  /** The restaurants of every area with all their dishes, whatever the limits: for a lunch chosen somewhere else, or before a limit. */
  everywhere: PilotDataResult;
  /** The restaurants Today picks from: `data`, and with `distances` also those close by in another area. */
  nearby: PilotDataResult;
  /** How far each restaurant is; null when the phone's position is not used or not known, or lunch is tomorrow. */
  distances: Distances | null;
  /** Where the phone is, known and forgotten together with `distances`.  Never saved, sent or logged. */
  position: Point | null;
  /** Restaurants just outside the area, where a pick already on screen may be; none unless following the phone, and none it has left behind. */
  across: Restaurant[];
  /** Today waits a moment for the phone's position, because a pick on screen no longer changes. */
  holding: boolean;
  ready: boolean;
  settings: PersonalSettings;
  events: NoshEvent[];
  now: Date;
  /** Reads the clock now.  After a sleep, a tapped notification can come before iOS says that the app is active. */
  catchUp: () => void;
  /** The slide whose undo is still running.  In memory only. */
  onWay: OnWay | null;
  setOnWay: (next: OnWay | null) => void;
  lunch: LunchWindow;
  /** Pick each scheduled reminder named, by lunch window ("dishId@restaurant"). */
  announced: AnnouncedPicks;
  /** The named pick that leads this lunch.  With distances, only once its reminder has come: until then it can still be changed. */
  promised: string | undefined;
  saveAnnounced: (next: AnnouncedPicks) => Promise<void>;
  /** Picks whose ticket was on screen, by lunch window; their dishes rest for a week. */
  shown: ShownPicks;
  /** The shown picks of this lunch that stay put.  With distances, not those shown only before its day. */
  settled: readonly string[];
  /** `place` is the branch it was shown at, which stays the same while the app runs. */
  markShown: (windowKey: string, pick: string, place?: Restaurant) => Promise<void>;
  /** The towns on the map for the last lunch it was drawn for, or null. */
  mapSet: DaySet | null;
  saveMapSet: (next: DaySet) => Promise<void>;
  /** The area picks come from. */
  area: Area;
  /** Areas that can be chosen: they have dishes. */
  readyAreas: Area[];
  /** "in Oakland" or "where you are" when the phone is somewhere without dishes, else null. */
  elsewhere: string | null;
  /** Following the phone has just moved the picks to another area. */
  moved: boolean;
  seenMove: () => void;
  /** Following is on, but iOS does not allow it. */
  locationOff: boolean;
  /**
   * Looks for the area with `find`, uses it, and keeps following the phone.  Null when
   * something newer came first: another look, an area picked by hand, or Erase.
   */
  locateArea: (find: FindArea) => Promise<Found | null>;
  /** The answer to a look still running is no longer wanted. */
  dropLook: () => void;
  /** An area picked by hand; stops following the phone. */
  setArea: (id: string) => Promise<void>;
  stopFollowing: () => Promise<void>;
  updateSettings: (patch: Partial<PersonalSettings>) => Promise<PersonalSettings>;
  /** Append an event; false when it already existed (a double tap). */
  append: (draft: EventDraft) => Promise<boolean>;
  confirmMeal: (input: ConfirmInput) => Promise<ConfirmEvent>;
  /** Takes a dish off the loved ones: its pin, and what lunches said.  The lunches stay in the journal. */
  removeLoved: (dishId: number) => Promise<void>;
  eraseAll: () => Promise<void>;
}

/** Exported for the server source, which gives the screens its own history and dishes through it (D074). */
export const PersonalContext = createContext<PersonalContextValue | null>(null);

interface Props {
  children: ReactNode;
  data: PilotDataResult;
  storage: KeyValueStorage;
  clock?: () => Date;
  /** The areas that can be chosen, when the data does not say it: the server does (D074). */
  areas?: Area[];
}

/** How long Today may wait for the phone's position after the app comes to the front. */
export const HOLD_MS = 2500;
/** Distances older than this are forgotten: the user may be somewhere else. */
export const DISTANCE_AGE_MS = 30 * 60_000;

const TICK_MS = 30_000;

const systemClock = () => new Date();

export function PersonalProvider({ children, data: everything, storage, clock = systemClock, areas }: Props) {
  const [store] = useState(() => new EventStore(storage, undefined, clock));
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<PersonalSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  const [events, setEvents] = useState<NoshEvent[]>([]);
  const [announced, setAnnounced] = useState<AnnouncedPicks>({});
  const [shown, setShown] = useState<ShownPicks>({});
  const shownRef = useRef(shown);
  const [early, setEarly] = useState<EarlyPicks>(NOT_EARLY);
  const earlyRef = useRef(early);
  const [mapSet, setMapSet] = useState<DaySet | null>(null);
  const [elsewhere, setElsewhere] = useState<string | null>(null);
  /** The lunch during which the area moved: the remark about it is for that lunch only. */
  const [movedAt, setMovedAt] = useState<string | null>(null);
  const [locationOff, setLocationOff] = useState(false);
  const look = useRef(0);
  /** From the phone's last look.  In memory only: never saved, sent or logged (D070). */
  const [measured, setMeasured] = useState<{ distances: Distances; position: Point | null; at: number } | null>(null);
  /** The restaurants the phone was too far from at that look, to keep a pick made there (D071).  Outlives `measured`, so that such a pick does not come back; in memory only too. */
  const [behind, setBehind] = useState<readonly Restaurant[]>([]);
  /** The app has just come to the front, and the phone may still be looking. */
  const [waiting, setWaiting] = useState(true);
  /** The branches this lunch's picks were on screen with.  Those from before its day (`ahead`) make room for the ones of the day itself. */
  const [seen, setSeen] = useState<{ windowKey: string; ahead: boolean; places: Restaurant[] }>({ windowKey: '', ahead: false, places: [] });
  const settingsQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [now, setNow] = useState(() => clock());
  const tickRef = useRef<() => void>(() => undefined);
  const [onWay, setOnWay] = useState<OnWay | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadSettings(storage),
      store.load(),
      storage.getItem(ANNOUNCED_KEY),
      storage.getItem(SHOWN_KEY),
      storage.getItem(MAP_KEY),
      storage.getItem(EARLY_KEY),
    ]).then(([s, e, a, sh, m, ea]) => {
      if (!active) return;
      settingsRef.current = s;
      setSettings(s);
      setEvents(e);
      setAnnounced(parseAnnounced(a));
      shownRef.current = parseShown(sh);
      setShown(shownRef.current);
      earlyRef.current = parseEarly(ea);
      setEarly(earlyRef.current);
      setMapSet(parseDaySet(m));
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [storage, store]);

  // Keep "now" fresh so the lunch window rolls over while the app is open.
  useEffect(() => {
    let last = clock().getTime();
    const tick = () => {
      const time = clock();
      setNow(time);
      // The app was asleep.  iOS runs this timer again just before it says that the app is active.
      if (time.getTime() - last > 2 * TICK_MS) setWaiting(true);
      last = time.getTime();
      setMeasured((m) => (m && time.getTime() - m.at > DISTANCE_AGE_MS ? null : m));
    };
    tickRef.current = tick;
    const timer = setInterval(tick, TICK_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      tick();
      setWaiting(true);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [clock]);

  useEffect(() => {
    if (!ready || !waiting) return;
    const timer = setTimeout(() => setWaiting(false), HOLD_MS);
    return () => clearTimeout(timer);
  }, [ready, waiting]);

  // Everything below picks, plans and draws from what the user's limits leave.
  const { limits } = settings;
  const bundled = useMemo<PilotDataResult>(() => (everything.ok ? { ok: true, data: withinLimits(everything.data, limits) } : everything), [everything, limits]);

  /** One after another, each on top of the last, so that no two saves lose a change.  `wanted` is asked when its turn comes; `also` changes with it on screen. */
  const queueSettings = (patch: Partial<PersonalSettings> | ((was: PersonalSettings) => Partial<PersonalSettings>), wanted: () => boolean = () => true, also: () => void = () => undefined) => {
    const save = settingsQueue.current.then(async () => {
      if (!wanted()) return settingsRef.current;
      const was = settingsRef.current;
      const next = { ...was, ...(typeof patch === 'function' ? patch(was) : patch) };
      await saveSettings(storage, next);
      settingsRef.current = next;
      setSettings(next);
      if (wanted()) also(); // something newer can have come while this was being saved
      return next;
    });
    settingsQueue.current = save.catch(() => undefined);
    return save;
  };
  const updateSettings = (patch: Partial<PersonalSettings>) => queueSettings(patch);

  const append = async (draft: EventDraft) => {
    if (draft.type === 'response' && draft.action === 'reset_passes' && isDayOf(draft.windowKey)) {
      const back = bringBack(shownRef.current, earlyRef.current, draft.windowKey, sessionFor(events, draft.windowKey).skip);
      if (back) await saveShown(back.shown, back.early); // first, so that no other pick is on screen in between
    }
    const r = await store.append(draft);
    setEvents(r.events);
    return r.added;
  };

  const confirmMeal = async (input: ConfirmInput) => {
    const r = await store.confirmMeal(input, settingsRef.current.seeds);
    setEvents(r.events);
    return r.confirm;
  };

  const removeLoved = async (dishId: number) => {
    const draft = unloveDraft(events, dishId);
    if (draft) await append(draft);
    if (settingsRef.current.seeds.includes(dishId)) await queueSettings((was) => ({ seeds: was.seeds.filter((id) => id !== dishId) }));
  };

  const saveAnnounced = async (next: AnnouncedPicks) => {
    const epoch = reminderEpoch();
    await storage.setItem(ANNOUNCED_KEY, JSON.stringify(next));
    if (epoch !== reminderEpoch()) {
      // Erased while this write was in flight: do not bring the picks back.
      await storage.removeItem(ANNOUNCED_KEY);
      return;
    }
    setAnnounced(next);
  };

  const isDayOf = (windowKey: string) => windowKey.startsWith(localDate(clock()));

  const saveShown = async (next: ShownPicks, nextEarly: EarlyPicks) => {
    const epoch = reminderEpoch();
    const wasEarly = earlyRef.current;
    const wasShown = shownRef.current;
    // Before the writes, so quick calls build on each other.
    earlyRef.current = nextEarly;
    shownRef.current = next;
    setEarly(nextEarly);
    setShown(next);
    if (nextEarly !== wasEarly) {
      await storage.setItem(EARLY_KEY, JSON.stringify(nextEarly));
      if (epoch !== reminderEpoch()) {
        await storage.removeItem(EARLY_KEY);
        return;
      }
    }
    if (next === wasShown) return;
    // The newest list: another call can have saved its own while this one waited.
    await storage.setItem(SHOWN_KEY, JSON.stringify(shownRef.current));
    // Erased while this write was in flight: do not bring the list back.
    if (epoch !== reminderEpoch()) await storage.removeItem(SHOWN_KEY);
  };

  const saveMapSet = async (next: DaySet) => {
    if (sameDaySet(mapSet, next)) return;
    setMapSet(next);
    const epoch = reminderEpoch();
    await storage.setItem(MAP_KEY, JSON.stringify(next));
    // Erased while this write was in flight: do not bring the map back.
    if (epoch !== reminderEpoch()) await storage.removeItem(MAP_KEY);
  };

  const eraseAll = async () => {
    look.current += 1;
    setMeasured(null);
    setBehind([]);
    setSeen({ windowKey: '', ahead: false, places: [] });
    bumpReminderEpoch(); // a reschedule in flight must not write its picks back
    await store.clear();
    await storage.removeItem(SETTINGS_KEY);
    await storage.removeItem(ANNOUNCED_KEY);
    await storage.removeItem(SHOWN_KEY);
    await storage.removeItem(EARLY_KEY);
    await storage.removeItem(MAP_KEY);
    setElsewhere(null);
    setMovedAt(null);
    setLocationOff(false);
    setMapSet(null);
    shownRef.current = {};
    earlyRef.current = NOT_EARLY;
    setEarly(NOT_EARLY);
    setShown({});
    setAnnounced({});
    settingsRef.current = DEFAULT_SETTINGS;
    setSettings(DEFAULT_SETTINGS);
    setEvents([]);
  };

  const readyAreas = useMemo(() => areas ?? (everything.ok ? areasWithDishes(everything.data) : []), [areas, everything]);
  // A saved area can lose its dishes in a later build.
  const area = readyAreas.find((a) => a.id === settings.area.id) ?? readyAreas[0] ?? areaById(settings.area.id) ?? AREAS[0];
  const data = useMemo<PilotDataResult>(
    () => (bundled.ok ? { ok: true, data: dataIn(bundled.data, area.id) } : bundled),
    [bundled, area.id],
  );

  const lunch = useMemo(() => currentLunchWindow(now), [now]);

  const wk = lunch.key;
  const { reminder } = settings;
  // At the reminder's own time, not up to 30 seconds later: from then on the pick it named leads.
  useEffect(() => {
    const left = fireTime(wk, reminder).getTime() - clock().getTime();
    if (!reminder.enabled || left <= 0) return;
    const timer = setTimeout(() => setNow(clock()), left + 50);
    return () => clearTimeout(timer);
  }, [wk, reminder, clock]);
  const { follow } = settings.area;
  const distances = follow && lunch.isToday ? (measured?.distances ?? null) : null;
  const position = distances && (measured?.position ?? null);
  const named = announced[wk];
  const told = firedPicks(announced, reminder, now)[wk];
  const promised = distances ? told : named;
  const settled = useMemo(() => {
    const picks = shown[wk] ?? [];
    const last = earlyFor(early, wk);
    return distances && last.length ? picks.filter((p) => !last.includes(p)) : picks;
  }, [shown, early, wk, distances]);
  const across = useMemo(
    () => (bundled.ok && follow ? acrossBorder(bundled.data, area).filter((r) => !behind.some((b) => samePlace(b, r))) : []),
    [bundled, follow, area, behind],
  );
  const nearby = useMemo<PilotDataResult>(() => {
    if (!bundled.ok || !data.ok || !follow || !lunch.isToday) return data;
    const places = placesFor({
      here: data.data,
      across,
      // The passed ones too: a pass counts only while its restaurant is in the list.
      picks: [...settled, ...sessionFor(events, wk).skip, ...(promised ? [promised] : [])],
      near: distances && { distances, everywhere: bundled.data.restaurants },
      announced: promised,
      seen: seen.windowKey === wk ? seen.places.filter((p) => settled.some((k) => restaurantOf(k) === p.name)) : [],
    });
    return places === data.data ? data : { ok: true, data: places };
  }, [bundled, data, follow, lunch.isToday, wk, promised, settled, events, across, distances, seen]);
  const holding =
    waiting && follow && !locationOff && lunch.isToday && !distances && (shown[wk] ?? []).every((p) => earlyFor(early, wk).includes(p)) && !told &&
    sessionFor(events, wk).state === 'pick';

  const markShown = async (windowKey: string, pick: string, place?: Restaurant) => {
    const ahead = !isDayOf(windowKey);
    if (place) {
      setSeen((was) => {
        const places = was.windowKey === windowKey && was.ahead === ahead ? was.places : [];
        return places.some((p) => p.name === place.name) ? was : { windowKey, ahead, places: [...places, place] };
      });
    }
    // Not following, there is nothing to wait for: the pick stays put, also when location is turned on later.
    const nextEarly = ahead && !settingsRef.current.area.follow ? earlyRef.current : markEarly(earlyRef.current, shownRef.current, windowKey, pick, ahead);
    let next = addShown(shownRef.current, windowKey, pick);
    // Those of another area go last, so that this one leads, in the reminder and after a restart too.
    if (nearby.ok) next = putLast(next, windowKey, (next[windowKey] ?? []).filter((p) => !picksIn(nearby.data, [p]).length));
    await saveShown(earlyLast(next, nextEarly, windowKey), nextEarly);
  };

  const locateArea = async (find: FindArea) => {
    look.current += 1;
    const mine = look.current;
    const current = () => look.current === mine;
    const found = await find(readyAreas, bundled.ok ? bundled.data.restaurants : []);
    if (!current()) return null;
    setLocationOff(found.kind === 'denied');
    if (found.kind !== 'found') {
      if (found.kind !== 'unknown') setMeasured(null);
      setWaiting(false);
      return found;
    }
    const { here, use } = found;
    // Together with the area, so that Today never picks with the one and not the other.
    const measure = () => {
      setMeasured(found.distances && { distances: found.distances, position: found.position ?? null, at: clock().getTime() });
      if (found.distances && bundled.ok) {
        const far = leftBehind(acrossBorder(bundled.data, use ?? area), found.distances);
        setBehind((had) => (had.length === far.length && far.every((r, i) => r === had[i]) ? had : far)); // the same list plans no reminders again
      }
      setWaiting(false);
    };
    const was = settingsRef.current.area;
    const id = use?.id ?? area.id;
    if (was.id !== id || !was.follow) await queueSettings({ area: { id, follow: true } }, current, measure);
    else measure();
    if (!current()) return null;
    if (id !== area.id) setMovedAt(was.follow ? lunch.key : null);
    setElsewhere(use ? null : here ? `in ${here.name}` : 'where you are');
    return found;
  };
  const catchUp = useCallback(() => tickRef.current(), []);
  const dropLook = () => {
    look.current += 1;
  };

  const setArea = async (id: string) => {
    dropLook();
    setMeasured(null);
    setBehind([]);
    await updateSettings({ area: { id, follow: false } });
    setElsewhere(null);
    setMovedAt(null);
    setLocationOff(false);
  };

  const stopFollowing = () => setArea(area.id);

  const value: PersonalContextValue = {
    data,
    everywhere: everything,
    nearby,
    distances,
    position,
    across,
    holding,
    ready,
    settings,
    events,
    now,
    catchUp,
    onWay,
    setOnWay,
    lunch,
    announced,
    promised,
    saveAnnounced,
    shown,
    settled,
    markShown,
    mapSet,
    saveMapSet,
    area,
    readyAreas,
    elsewhere,
    moved: movedAt === lunch.key,
    seenMove: () => setMovedAt(null),
    locationOff: locationOff && settings.area.follow,
    locateArea,
    dropLook,
    setArea,
    stopFollowing,
    updateSettings,
    append,
    confirmMeal,
    removeLoved,
    eraseAll,
  };

  return <PersonalContext.Provider value={value}>{children}</PersonalContext.Provider>;
}

export function usePersonal(): PersonalContextValue {
  const v = useContext(PersonalContext);
  if (!v) throw new Error('usePersonal must be used inside <PersonalProvider>.');
  return v;
}
