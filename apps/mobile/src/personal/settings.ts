/** Personal settings kept on the phone: onboarding, taste seeds, reminder, daily reveal. */

import type { KeyValueStorage } from './events';
import { DEFAULT_REMINDER, type ReminderSettings } from './reminder';

export interface PersonalSettings {
  onboarded: boolean;
  /** Dishes the user said they already enjoy, in the order chosen. */
  seeds: number[];
  reminder: ReminderSettings;
  /** Show the pick face down at lunch until the user turns it over. */
  revealPick: boolean;
  /** Lunch window ("YYYY-MM-DD#lunch") the user last turned over, so reopening keeps it face up. */
  revealedWindow: string | null;
}

export const SETTINGS_KEY = 'nosh.personal.settings.v1';

export const DEFAULT_SETTINGS: PersonalSettings = {
  onboarded: false,
  seeds: [],
  reminder: DEFAULT_REMINDER,
  revealPick: true,
  revealedWindow: null,
};

export function parseSettings(raw: string | null): PersonalSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const v = JSON.parse(raw) as Partial<PersonalSettings>;
    const r = (v.reminder ?? {}) as Partial<ReminderSettings>;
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
