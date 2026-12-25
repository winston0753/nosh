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
import { AREAS, areaById, dataIn, readyAreas as areasWithDishes, type Area, type Placed } from './area/areas';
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
  /** Use what the phone found, and keep following it. */
  applyPlace: (place: Placed) => Promise<void>;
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
  const [moved, setMoved] = useState(false);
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

  const updateSettings = async (patch: Partial<PersonalSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    await saveSettings(storage, next);
    settingsRef.current = next;
    setSettings(next);
    return next;
  };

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
    bumpReminderEpoch(); // a reschedule in flight must not write its picks back
    await store.clear();
    await storage.removeItem(SETTINGS_KEY);
    await storage.removeItem(ANNOUNCED_KEY);
    await storage.removeItem(SHOWN_KEY);
    await storage.removeItem(MAP_KEY);
    setElsewhere(null);
    setMoved(false);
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

  const applyPlace = async ({ here, use }: Placed) => {
    const id = use?.id ?? area.id;
    const was = settingsRef.current.area;
    if (was.id !== id || !was.follow) await updateSettings({ area: { id, follow: true } });
    if (id !== area.id) setMoved(was.follow);
    setElsewhere(use ? null : here ? `in ${here.name}` : 'where you are');
  };

  const setArea = async (id: string) => {
    await updateSettings({ area: { id, follow: false } });
    setElsewhere(null);
    setMoved(false);
  };

  const stopFollowing = () => setArea(area.id);

  const lunch = useMemo(() => currentLunchWindow(now), [now]);

  const value: PersonalContextValue = {
    data,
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
    moved,
    seenMove: () => setMoved(false),
    applyPlace,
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
