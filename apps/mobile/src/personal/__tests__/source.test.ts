/** The one place that chooses between the phone and the server (D074). */

import { readServerSource } from '../../server/serverMode';

jest.mock('expo-notifications', () => ({}));

describe.each([
  [false, 'the phone’s own hooks'],
  [true, 'the server’s'],
])('with the server source %s', (isServerSource, which) => {
  it(`gives ${which}`, () => {
    jest.isolateModules(() => {
      jest.doMock('../../server/serverMode', () => ({ isServerSource }));
      const source = jest.requireActual<typeof import('../source')>('../source');
      const server = jest.requireActual<typeof import('../../server/ServerContext')>('../../server/ServerContext');
      expect([source.useLunch, source.useQuestions, source.useReminders, source.useDishFinder].map((f) => f.name)).toEqual(
        isServerSource
          ? ['useServerLunch', 'useServerQuestions', 'useServerReminders', 'useServerSearch']
          : ['useToday', 'useAfterLunch', 'usePhoneReminders', 'useDishSearch'],
      );
      expect(source.useLunch === server.useServerLunch).toBe(isServerSource);
      expect(source.LOCATION_WORDS.switch).toContain('Your position never leaves the phone');
      expect(/server/.test(source.LOCATION_WORDS.switch)).toBe(isServerSource);
      if (!isServerSource) expect(source.useAccount()).toBeNull();
    });
  });
});

it('is off unless the build says server', () => {
  expect([undefined, '', 'phone', 'personal', ' Server '].map(readServerSource)).toEqual([false, false, false, false, true]);
});
