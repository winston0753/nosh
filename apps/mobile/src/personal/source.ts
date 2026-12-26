/**
 * Where picks, history and settings come from, chosen once when the app is built (D074):
 * the phone itself, or the server with EXPO_PUBLIC_NOSH_SOURCE=server.  Screens take these
 * names and do not know which one it is.  What both have in common goes through
 * `usePersonal`, whose values the server source replaces (`server/ServerRoot.tsx`).
 */

import {
  useServerAccount, useServerLunch, useServerQuestions, useServerReminders, useServerSearch, useServerShelf, type Account,
} from '../server/ServerContext';
import { isServerSource } from '../server/serverMode';
import { useAfterLunch } from './home/useAfterLunch';
import { useDishSearch } from './onboarding/useDishSearch';
import type { PilotData } from './types';
import { useCheckInSync } from './useCheckInSync';
import { useReminderSync } from './useReminderSync';
import { useToday } from './useToday';

/** Today's pick and its answers. */
export const useLunch = isServerSource ? useServerLunch : useToday;
/** The questions after lunch. */
export const useQuestions = isServerSource ? useServerQuestions : useAfterLunch;
function usePhoneReminders(): void {
  useReminderSync();
  useCheckInSync();
}
/** Keeps the scheduled notifications right.  The one after lunch is only on the phone's own source. */
export const useReminders = isServerSource ? useServerReminders : usePhoneReminders;
/** The data whose dishes can be pinned, and a search in them. */
export const useShelf = isServerSource ? useServerShelf : (data: PilotData) => data;
export const useDishFinder = isServerSource ? useServerSearch : useDishSearch;
/** What location is used for, under its switch and in onboarding. */
export const LOCATION_WORDS = isServerSource
  ? {
      switch: 'Only while Nosh is open. Your phone works out the area and how far the walk is. Your position never leaves the phone. Nosh’s server gets the area’s name and the restaurant chosen for you.',
      ask: 'Nosh looks only while it’s open. Your position never leaves the phone. Nosh’s server gets the name of your area.',
    }
  : {
      switch: 'Only while Nosh is open. Your phone works out the area and how far the walk is. Your position never leaves the phone, and only the area’s name is kept.',
      ask: 'Nosh looks only while it’s open. Your phone works out the area and the walk. Your position never leaves it, and only the area’s name is kept.',
    };
/** The signed-in account; null when there is none, as always on the phone's own source. */
export const useAccount: () => Account | null = isServerSource ? useServerAccount : () => null;
