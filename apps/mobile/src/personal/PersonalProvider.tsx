/**
 * State for personal mode: bundled data, on-device settings and the event log.
 * Everything stays on the phone; nothing here makes a network call.  `data` holds
 * only the restaurants of the lunch area, so every pick and reminder keeps to it.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { AREAS, areaById, dataIn, readyAreas as areasWithDishes, type Area } from './area/areas';
import type { Found } from './area/phone';
import type { PilotDataResult } from './data';
import {
  EventStore,
  type ConfirmEvent,
  type ConfirmInput,
  type EventDraft,
  type KeyValueStorage,
  type NoshEvent,
} from './events';
import { currentLunchWindow, type LunchWindow } from './mealWindow';
import { MAP_KEY, parseDaySet, sameDaySet, type DaySet } from './map/mapDay';
import { ANNOUNCED_KEY, parseAnnounced, type AnnouncedPicks } from './reminder';
import { SHOWN_KEY, addShown, parseShown, type ShownPicks } from './recent';
import { bumpReminderEpoch, reminderEpoch } from './reminderQueue';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  loadSettings,
  saveSettings,
  type PersonalSettings,
} from './settings';

export interface PersonalContextValue {
  data: PilotDataResult;
  /** The restaurants of every area, for a lunch chosen somewhere else. */
  everywhere: PilotDataResult;
  ready: boolean;
  settings: PersonalSettings;
  events: NoshEvent[];
  now: Date;
  lunch: LunchWindow;
  /** Pick each scheduled reminder named, by lunch window ("dishId@restaurant"). */
  announced: AnnouncedPicks;
  saveAnnounced: (next: AnnouncedPicks) => Promise<void>;
  /** Picks whose ticket was on screen, by lunch window; their dishes rest for a week. */
  shown: ShownPicks;
  markShown: (windowKey: string, pick: string) => Promise<void>;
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
  locateArea: (find: (ready: readonly Area[]) => Promise<Found>) => Promise<Found | null>;
  /** The answer to a look still running is no longer wanted. */
  dropLook: () => void;
  /** An area picked by hand; stops following the phone. */
  setArea: (id: string) => Promise<void>;
  stopFollowing: () => Promise<void>;
  updateSettings: (patch: Partial<PersonalSettings>) => Promise<PersonalSettings>;
  /** Append an event; false when it already existed (a double tap). */
  append: (draft: EventDraft) => Promise<boolean>;
  confirmMeal: (input: ConfirmInput) => Promise<ConfirmEvent>;
  eraseAll: () => Promise<void>;
}

const PersonalContext = createContext<PersonalContextValue | null>(null);

interface Props {
  children: ReactNode;
  data: PilotDataResult;
  storage: KeyValueStorage;
  clock?: () => Date;
}

const systemClock = () => new Date();

export function PersonalProvider({ children, data: bundled, storage, clock = systemClock }: Props) {
  const [store] = useState(() => new EventStore(storage, undefined, clock));
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<PersonalSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  const [events, setEvents] = useState<NoshEvent[]>([]);
  const [announced, setAnnounced] = useState<AnnouncedPicks>({});
  const [shown, setShown] = useState<ShownPicks>({});
  const shownRef = useRef(shown);
  const [mapSet, setMapSet] = useState<DaySet | null>(null);
  const [elsewhere, setElsewhere] = useState<string | null>(null);
  /** The lunch during which the area moved: the remark about it is for that lunch only. */
  const [movedAt, setMovedAt] = useState<string | null>(null);
  const [locationOff, setLocationOff] = useState(false);
  const look = useRef(0);
  const settingsQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [now, setNow] = useState(() => clock());

  useEffect(() => {
    let active = true;
    Promise.all([
      loadSettings(storage),
      store.load(),
      storage.getItem(ANNOUNCED_KEY),
      storage.getItem(SHOWN_KEY),
      storage.getItem(MAP_KEY),
    ]).then(([s, e, a, sh, m]) => {
      if (!active) return;
      settingsRef.current = s;
      setSettings(s);
      setEvents(e);
      setAnnounced(parseAnnounced(a));
      shownRef.current = parseShown(sh);
      setShown(shownRef.current);
      setMapSet(parseDaySet(m));
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [storage, store]);

  // Keep "now" fresh so the lunch window rolls over while the app is open.
  useEffect(() => {
    const tick = () => setNow(clock());
    const timer = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [clock]);

  /** One after another, each on top of the last, so that no two saves lose a change.  `wanted` is asked when its turn comes. */
  const queueSettings = (patch: Partial<PersonalSettings>, wanted: () => boolean = () => true) => {
    const save = settingsQueue.current.then(async () => {
      if (!wanted()) return settingsRef.current;
      const next = { ...settingsRef.current, ...patch };
      await saveSettings(storage, next);
      settingsRef.current = next;
      setSettings(next);
      return next;
    });
    settingsQueue.current = save.catch(() => undefined);
    return save;
  };
  const updateSettings = (patch: Partial<PersonalSettings>) => queueSettings(patch);

  const append = async (draft: EventDraft) => {
    const r = await store.append(draft);
    setEvents(r.events);
    return r.added;
  };

  const confirmMeal = async (input: ConfirmInput) => {
    const r = await store.confirmMeal(input, settingsRef.current.seeds);
    setEvents(r.events);
    return r.confirm;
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

  const markShown = async (windowKey: string, pick: string) => {
    const next = addShown(shownRef.current, windowKey, pick);
    if (next === shownRef.current) return;
    shownRef.current = next; // before the write, so quick calls build on each other
    setShown(next);
    const epoch = reminderEpoch();
    await storage.setItem(SHOWN_KEY, JSON.stringify(next));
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
    bumpReminderEpoch(); // a reschedule in flight must not write its picks back
    await store.clear();
    await storage.removeItem(SETTINGS_KEY);
    await storage.removeItem(ANNOUNCED_KEY);
    await storage.removeItem(SHOWN_KEY);
    await storage.removeItem(MAP_KEY);
    setElsewhere(null);
    setMovedAt(null);
    setLocationOff(false);
    setMapSet(null);
    shownRef.current = {};
    setShown({});
    setAnnounced({});
    settingsRef.current = DEFAULT_SETTINGS;
    setSettings(DEFAULT_SETTINGS);
    setEvents([]);
  };

  const readyAreas = useMemo(() => (bundled.ok ? areasWithDishes(bundled.data) : []), [bundled]);
  // A saved area can lose its dishes in a later build.
  const area = readyAreas.find((a) => a.id === settings.area.id) ?? readyAreas[0] ?? areaById(settings.area.id) ?? AREAS[0];
  const data = useMemo<PilotDataResult>(
    () => (bundled.ok ? { ok: true, data: dataIn(bundled.data, area.id) } : bundled),
    [bundled, area.id],
  );

  const lunch = useMemo(() => currentLunchWindow(now), [now]);

  const locateArea = async (find: (ready: readonly Area[]) => Promise<Found>) => {
    look.current += 1;
    const mine = look.current;
    const current = () => look.current === mine;
    const found = await find(readyAreas);
    if (!current()) return null;
    setLocationOff(found.kind === 'denied');
    if (found.kind !== 'found') return found;
    const { here, use } = found;
    const was = settingsRef.current.area;
    const id = use?.id ?? area.id;
    if (was.id !== id || !was.follow) await queueSettings({ area: { id, follow: true } }, current);
    if (!current()) return null;
    if (id !== area.id) setMovedAt(was.follow ? lunch.key : null);
    setElsewhere(use ? null : here ? `in ${here.name}` : 'where you are');
    return found;
  };
  const dropLook = () => {
    look.current += 1;
  };

  const setArea = async (id: string) => {
    dropLook();
    await updateSettings({ area: { id, follow: false } });
    setElsewhere(null);
    setMovedAt(null);
    setLocationOff(false);
  };

  const stopFollowing = () => setArea(area.id);

  const value: PersonalContextValue = {
    data,
    everywhere: bundled,
    ready,
    settings,
    events,
    now,
    lunch,
    announced,
    saveAnnounced,
    shown,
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
    eraseAll,
  };

  return <PersonalContext.Provider value={value}>{children}</PersonalContext.Provider>;
}

export function usePersonal(): PersonalContextValue {
  const v = useContext(PersonalContext);
  if (!v) throw new Error('usePersonal must be used inside <PersonalProvider>.');
  return v;
}
