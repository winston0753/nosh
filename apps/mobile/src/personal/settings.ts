/** Personal settings kept on the phone: onboarding, taste seeds, reminder, daily reveal, lunch area. */

import { FIRST_AREA, areaById } from './area/areas';
import type { KeyValueStorage } from './events';
import { NO_LIMITS, parseLimits, type Limits } from './limits';
import { DEFAULT_REMINDER, type ReminderSettings } from './reminder';

/** Where lunch is: the name of an area, never a position (D035, D069). */
export interface AreaSettings {
  id: string;
  /** Follow the phone's location while the app is open. */
  follow: boolean;
}

export interface PersonalSettings {
  onboarded: boolean;
  /** Dishes the user said they already enjoy, in the order chosen. */
  seeds: number[];
  reminder: ReminderSettings;
  /** Show the pick face down at lunch until the user turns it over. */
  revealPick: boolean;
  /** Lunch window ("YYYY-MM-DD#lunch") the user last turned over, so reopening keeps it face up. */
  revealedWindow: string | null;
  /** One notification after a lunch the user went for, while iOS allows notifications. */
  askAfter: boolean;
  /** What the user does not eat, and the most a dish may cost. */
  limits: Limits;
  area: AreaSettings;
}

export const SETTINGS_KEY = 'nosh.personal.settings.v1';

export const DEFAULT_SETTINGS: PersonalSettings = {
  onboarded: false,
  seeds: [],
  reminder: DEFAULT_REMINDER,
  revealPick: true,
  revealedWindow: null,
  askAfter: true,
  limits: NO_LIMITS,
  area: { id: FIRST_AREA, follow: false },
};

export function parseSettings(raw: string | null): PersonalSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const v = JSON.parse(raw) as Partial<PersonalSettings>;
    const r = (v.reminder ?? {}) as Partial<ReminderSettings>;
    const a = (v.area ?? {}) as Partial<AreaSettings>;
    return {
      onboarded: v.onboarded === true,
      seeds: Array.isArray(v.seeds) ? v.seeds.filter((x): x is number => typeof x === 'number') : [],
      reminder: {
        enabled: r.enabled === true,
        hour: typeof r.hour === 'number' ? r.hour : DEFAULT_REMINDER.hour,
        minute: typeof r.minute === 'number' ? r.minute : DEFAULT_REMINDER.minute,
      },
      revealPick: v.revealPick !== false,
      revealedWindow: typeof v.revealedWindow === 'string' ? v.revealedWindow : null,
      askAfter: v.askAfter !== false,
      limits: parseLimits(v.limits),
      area: { id: typeof a.id === 'string' && areaById(a.id) ? a.id : FIRST_AREA, follow: a.follow === true },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function loadSettings(storage: KeyValueStorage): Promise<PersonalSettings> {
  return parseSettings(await storage.getItem(SETTINGS_KEY));
}

export async function saveSettings(storage: KeyValueStorage, s: PersonalSettings): Promise<void> {
  await storage.setItem(SETTINGS_KEY, JSON.stringify(s));
}
