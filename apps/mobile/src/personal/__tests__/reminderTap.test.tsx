/** Tapping a lunch reminder returns to the home screen that is already open, through the real router. */

import { router } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import RootLayout from '../../../app/_layout';
import PersonalLayout from '../../../app/personal/_layout';

let mockTap: object | null = null;
let mockHear: (() => void) | undefined;
jest.mock('expo-notifications', () => ({
  useLastNotificationResponse: () => {
    const [, again] = jest.requireActual<typeof React>('react').useReducer((n: number) => n + 1, 0);
    mockHear = again;
    return mockTap;
  },
}));
jest.mock('../notifications', () => ({ setForegroundHandler: () => undefined }));
jest.mock('../useReminderSync', () => ({ useReminderSync: () => undefined }));
jest.mock('../mode', () => ({ isPersonalMode: true }));
jest.mock('../bundledData', () => ({
  bundledPilotData: { ok: true, data: jest.requireActual('../__fixtures__/pilotFixture').pilotFixture },
}));
jest.mock('../deviceStorage', () => ({ deviceStorage: jest.requireActual('../events').memoryStorage({}) }));
jest.mock('../fonts', () => ({
  PersonalFontProvider: ({ children }: { children: React.ReactNode }) => children,
  useTasteFonts: () => undefined,
}));
jest.mock('../../auth/AuthProvider', () => ({ AuthProvider: () => null }));

const { useLocalSearchParams } = jest.requireActual<typeof import('expo-router')>('expo-router');
let homesMade = 0;
let homes = new Map<number, string | undefined>();
function Home() {
  const { reminder } = useLocalSearchParams<{ reminder?: string }>();
  const [id] = React.useState(() => (homesMade += 1));
  React.useEffect(() => {
    homes.set(id, reminder);
  }, [id, reminder]);
  return null;
}
const Other = () => null;

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => undefined);
};
async function open(location: string): Promise<ReactTestRenderer> {
  const context = inMemoryContext({
    _layout: RootLayout, 'personal/_layout': PersonalLayout, 'personal/index': Home, 'personal/history': Other,
    'personal/confirm': Other, 'personal/onboarding': Other, 'personal/settings': Other,
  });
  let screen: ReactTestRenderer | undefined;
  await act(async () => {
    screen = create(<ExpoRoot context={context as never} location={location} />);
  });
  await settle();
  return screen as ReactTestRenderer;
}
async function tapReminder(date: number) {
  mockTap = { notification: { date, request: { identifier: 'nosh-lunch-1', content: { data: { url: '/personal' } } } } };
  await act(async () => mockHear?.());
  await settle();
}

let screen: ReactTestRenderer;
beforeEach(() => {
  mockTap = null;
  homesMade = 0;
  homes = new Map();
});
afterEach(async () => {
  await act(async () => screen.unmount());
});

it.each(['/personal/history', '/personal/confirm'] as const)('goes back to the open home from %s', async (path) => {
  screen = await open('/personal');
  await act(async () => router.push(path as never));
  await settle();
  expect(router.canGoBack()).toBe(true);

  await tapReminder(1);
  expect([...homes]).toEqual([[1, 'nosh-lunch-11']]);
  expect(router.canGoBack()).toBe(false);
});

it('tells a home that is already in front, each time', async () => {
  screen = await open('/personal');
  await tapReminder(1);
  await tapReminder(2);
  expect([...homes]).toEqual([[1, 'nosh-lunch-12']]);
});

it('opens home when there is none to go back to', async () => {
  screen = await open('/personal/history');
  await tapReminder(1);
  expect([...homes]).toEqual([[1, 'nosh-lunch-11']]);
  expect(router.canGoBack()).toBe(false);
});
