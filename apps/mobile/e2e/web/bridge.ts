/**
 * What the stand-ins and the tests tell each other, as `window.noshE2E` in the page.
 * The tests use it through e2e/support; no test should have to touch it itself.
 */

export interface AlertButton {
  text: string;
  style?: string;
}

export interface ShownAlert {
  id: number;
  title: string;
  message: string;
  buttons: AlertButton[];
  /** The button that was pressed; null while the alert waits. */
  pressed: string | null;
}

export interface ScheduledNotification {
  identifier: string;
  content: { title?: string | null; body?: string | null; data?: Record<string, unknown> };
  /** Milliseconds since 1970. */
  at: number;
}

export type NotificationPermission = 'undecided' | 'granted' | 'denied';

export interface Bridge {
  /** Every alert so far, the newest last. */
  alerts: ShownAlert[];
  /** Presses a button of the alert that waits. */
  pressAlert: (id: number, text: string) => void;
  /** Taps a scheduled notification, as if it had come. */
  tapNotification: (identifier: string) => void;
}

declare global {
  interface Window {
    noshE2E?: Partial<Bridge>;
  }
}

/** The part of the bridge that this stand-in fills in. */
export function offer(part: Partial<Bridge>): void {
  window.noshE2E = { ...window.noshE2E, ...part };
}

/** Where the stand-ins keep what must survive a reload, beside the app's own storage. */
export const KEYS = {
  secure: 'e2e.secure.',
  /** What iOS would answer when the app asks for notifications, and whether it was asked. */
  permission: 'e2e.notifications.permission',
  answer: 'e2e.notifications.answer',
  scheduled: 'e2e.notifications.scheduled',
} as const;
