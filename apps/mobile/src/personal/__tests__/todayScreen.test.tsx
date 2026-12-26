/**
 * Today: three picks with a swipe up, the end of the three, slide to go with a
 * five-second undo (Go recorded only after it), the face-down reveal, and the
 * reminder's announced pick shown first.  The rules are the ones the old lunch
 * ticket had; only the words on screen differ.
 */

import React from 'react';
import { Alert, AppState, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import TodayScreen from '../../../app/personal/index';
import { pilotFixture } from '../__fixtures__/pilotFixture';
import { EVENTS_KEY, memoryStorage, type NoshEvent } from '../events';
import { PersonalProvider, usePersonal } from '../PersonalProvider';
import { ANNOUNCED_KEY } from '../reminder';
import { SETTINGS_KEY } from '../settings';

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../__fixtures__/nativeStandIns').reanimated);
jest.mock('react-native-gesture-handler', () => jest.requireActual('../__fixtures__/nativeStandIns').gestureHandler);
jest.mock('react-native-worklets', () => jest.requireActual('../__fixtures__/nativeStandIns').worklets);
jest.mock('../map/loadMapCanvas', () => jest.requireActual('../__fixtures__/nativeStandIns').mapCanvas);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));

const WK = '2026-12-14#lunch';
const monday9 = () => new Date(2026, 11, 14, 9, 0); // Mon 14 Dec 2026, 9:00 local

function storageWith(settings: Record<string, unknown>, extra: Record<string, string> = {}) {
  return memoryStorage({
    [SETTINGS_KEY]: JSON.stringify({ onboarded: true, seeds: [], reminder: { enabled: false, hour: 11, minute: 45 }, ...settings }),
    ...extra,
  });
}

async function render(storage: ReturnType<typeof memoryStorage>, clock = monday9, data = pilotFixture): Promise<ReactTestRenderer> {
  let r: ReactTestRenderer | undefined;
  await act(async () => {
    r = create(
      <PersonalProvider data={{ ok: true, data }} storage={storage} clock={clock}>
        <TodayScreen />
      </PersonalProvider>,
    );
  });
  await act(async () => undefined);
  return r as ReactTestRenderer;
}

const byId = (r: ReactTestRenderer, id: string) =>
  r.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0] as ReactTestInstance | undefined;
/** The words inside a Text, including those of a Text nested in it. */
function plain(node: unknown): string {
  if (Array.isArray(node)) return node.map(plain).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return plain(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const texts = (r: ReactTestRenderer) =>
  r.root
    .findAllByType(Text)
    .map((t) => plain(t.props.children))
    .join(' | ');
/** The dish, or the message, at the top of the sheet. */
const title = (r: ReactTestRenderer) => plain(byId(r, 'title')?.props.children).split('\u00a0')[0];
/** All text and all labels, so nothing slips out to VoiceOver either. */
const everything = (r: ReactTestRenderer) =>
  `${texts(r)} ${r.root.findAll((n) => typeof n.props.accessibilityLabel === 'string').map((n) => n.props.accessibilityLabel).join(' ')}`;
const saved = (s: ReturnType<typeof memoryStorage>): NoshEvent[] => JSON.parse(s.data[EVENTS_KEY] ?? '[]');

async function press(r: ReactTestRenderer, id: string) {
  const node = byId(r, id);
  if (!node) throw new Error(`no ${id}`);
  await act(async () => {
    node.props.onPress?.();
  });
  await act(async () => undefined);
}

async function slide(r: ReactTestRenderer) {
  const stub = byId(r, 'go');
  if (!stub) throw new Error('no slide bar');
  await act(async () => {
    stub.props.onPress?.();
  });
}

// Fake timers throughout: the undo countdown and the fly-off animations run on them.
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  for (let i = 0; i < 3; i += 1) await act(async () => undefined);
}

describe('three picks', () => {
  it('Another records a pass with the existing event shape and moves to pick 2; three passes show the end card', async () => {
    const storage = storageWith({ revealPick: false });
    const r = await render(storage);
    expect(title(r)).toBe('Alpha Noodle Soup');
    const first = title(r);

    await press(r, 'another');
    await wait(700);
    const events = saved(storage);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'response', action: 'another', windowKey: WK });
    expect(events[0].id).toBe(`${WK}:another:0:${(events[0] as { dishId: number }).dishId}@${(events[0] as { restaurant: string }).restaurant}`);
    expect(title(r)).not.toBe(first);

    for (let i = 0; i < 2; i += 1) {
      await press(r, 'another');
      await wait(700);
    }
    expect(saved(storage)).toHaveLength(3);
    expect(texts(r)).toContain('That’s today’s three');
    expect(byId(r, 'another')).toBeUndefined();

    await press(r, 'see-again');
    expect(saved(storage).at(-1)).toMatchObject({ action: 'reset_passes', id: `${WK}:reset_passes:0` });
    expect(title(r)).toBe(first);
    await act(async () => r.unmount());
  });

  it('Not today from the end card skips the lunch, with Undo', async () => {
    const storage = storageWith({ revealPick: false });
    const r = await render(storage);
    for (let i = 0; i < 3; i += 1) {
      await press(r, 'another');
      await wait(700);
    }
    await press(r, 'deck-not-today');
    expect(saved(storage).at(-1)).toMatchObject({ action: 'not_today' });
    expect(texts(r)).toContain('Lunch skipped');
    await press(r, 'undo-not-today');
    expect(saved(storage).at(-1)).toMatchObject({ action: 'undo_not_today' });
    await act(async () => r.unmount());
  });
});

describe('an app left open since the morning', () => {
  // Alpha Kitchen closes at 2:00 PM and Gamma Grill at 3:00 PM.
  it('stops offering a place once it is about to close, and moves the lunch time up to now', async () => {
    let now = new Date(2026, 11, 14, 9, 0);
    const storage = storageWith({ revealPick: false });
    const r = await render(storage, () => now);
    expect(texts(r)).toContain('Today, 12:15 PM');
    expect(texts(r)).toContain('Alpha Kitchen');

    now = new Date(2026, 11, 14, 12, 10);
    await wait(30_000);
    expect(texts(r)).toContain('Today, 12:15 PM');
    expect(texts(r)).toContain('Alpha Kitchen'); // still the same pick at lunch

    now = new Date(2026, 11, 14, 13, 45);
    await wait(30_000);
    expect(texts(r)).toContain('Today, 1:45 PM');
    expect(texts(r)).not.toContain('Alpha Kitchen');
    expect(texts(r)).toContain('Gamma Grill');

    await press(r, 'lunch-time');
    expect(texts(r)).not.toContain('| 1:30 PM');
    expect(texts(r)).toContain('| 2:30 PM');

    now = new Date(2026, 11, 14, 14, 40); // after the last slot: Gamma Grill closes in 20 minutes
    await wait(30_000);
    expect(texts(r)).toContain('Nothing open');
    expect(texts(r)).toContain('at 2:40 PM');
    expect(texts(r)).not.toContain('Try another time');
    await act(async () => r.unmount());
  });

  it('keeps the lunch time of the Go afterwards', async () => {
    let now = new Date(2026, 11, 14, 12, 0);
    const r = await render(storageWith({ revealPick: false }), () => now);
    await slide(r);
    await wait(5100);
    now = new Date(2026, 11, 14, 13, 45);
    await wait(30_000);
    expect(texts(r)).toContain('Alpha Kitchen · 12:00 PM');
    expect(texts(r)).not.toContain('1:45 PM');
    await act(async () => r.unmount());
  });

  it('a tear left over from a lunch that ended does not block the next one', async () => {
    let now = new Date(2026, 11, 13, 14, 20); // Sunday: the fixture is given Sunday hours here
    const open = { sun: [[600, 960]], mon: [[600, 960]] } as (typeof pilotFixture.restaurants)[number]['hours'];
    const data = { ...pilotFixture, restaurants: pilotFixture.restaurants.map((x) => ({ ...x, hours: open })) };
    const storage = storageWith({ revealPick: false });
    const r = await render(storage, () => now, data);
    await wait(29_000);
    await slide(r);
    now = new Date(2026, 11, 13, 15, 0);
    await wait(1500); // the clock ticks over to Monday's lunch during the undo
    await wait(6000);
    expect(saved(storage)).toHaveLength(0);
    await slide(r);
    await wait(5100);
    expect(saved(storage)[0]).toMatchObject({ id: `${WK}:go` });
    await act(async () => r.unmount());
  });
});

describe('tear to Go', () => {
  it('says that the user is on the way from the slide until Go is saved, or undone', async () => {
    const ways: (string | null)[] = [];
    function Way() {
      const { onWay } = usePersonal();
      const key = onWay && `${onWay.windowKey} ${onWay.minute}`;
      React.useEffect(() => void ways.push(key), [key]);
      return null;
    }
    const storage = storageWith({ revealPick: false });
    let r: ReactTestRenderer | undefined;
    await act(async () => {
      r = create(
        <PersonalProvider data={{ ok: true, data: pilotFixture }} storage={storage} clock={monday9}>
          <TodayScreen />
          <Way />
        </PersonalProvider>,
      );
    });
    await act(async () => undefined);
    const screen = r as ReactTestRenderer;
    await slide(screen);
    await press(screen, 'undo-go');
    await slide(screen);
    expect(saved(storage)).toHaveLength(0);
    await wait(5100);
    expect(saved(storage)).toHaveLength(1);
    expect(ways).toEqual([null, `${WK} 735`, null, `${WK} 735`, null]);
    await act(async () => screen.unmount());
  });

  it('a slide whose undo ran out while iOS had stopped the app counts, also after its lunch', async () => {
    let now = monday9();
    const storage = storageWith({ revealPick: false });
    const listen = AppState.addEventListener as jest.Mock;
    listen.mockClear();
    const r = await render(storage, () => now);
    await slide(r);
    now = new Date(2026, 11, 14, 15, 20);
    jest.setSystemTime(Date.now() + 6 * 3_600_000); // no timer ran meanwhile
    await act(async () => listen.mock.calls.forEach(([, fn]) => fn('active')));
    await wait(1);
    expect(saved(storage)).toEqual([expect.objectContaining({ id: `${WK}:go` })]);
    await act(async () => r.unmount());
  });

  it('records Go only after the five-second undo runs out, then shows the hand-off', async () => {
    const storage = storageWith({ revealPick: false });
    const r = await render(storage);
    await slide(r);
    expect(byId(r, 'undo-go')).toBeDefined();
    expect(texts(r)).toContain('Undo · 5s');
    await act(async () => {
      jest.advanceTimersByTime(4900);
    });
    expect(saved(storage)).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    for (let i = 0; i < 5; i += 1) await act(async () => undefined);
    const events = saved(storage);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: `${WK}:go`, action: 'go', windowKey: WK });
    expect((events[0] as { pick?: { minute: number } }).pick?.minute).toBe(735);
    for (const id of ['dine-in', 'takeout', 'delivery', 'did-you-eat']) expect(byId(r, id)).toBeDefined();
    expect(byId(r, 'lunch-time')).toBeUndefined(); // the time is fixed after Go
    await act(async () => r.unmount());
  });

  it('Undo restores the stub and records nothing', async () => {
    const storage = storageWith({ revealPick: false });
    const r = await render(storage);
    await slide(r);
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(texts(r)).toContain('Undo · 3s');
    await press(r, 'undo-go');
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(saved(storage)).toHaveLength(0);
    expect(byId(r, 'undo-go')).toBeUndefined();
    expect(byId(r, 'go')).toBeDefined();
    await act(async () => r.unmount());
  });

  it('a tap on the stub while the card flies off (being passed) does not tear it', async () => {
    const storage = storageWith({ revealPick: false });
    const r = await render(storage);
    await act(async () => {
      byId(r, 'another')?.props.onPress?.();
    });
    await slide(r); // mid fly-off
    expect(byId(r, 'undo-go')).toBeUndefined();
    await wait(700);
    expect(saved(storage).map((e) => (e as { action: string }).action)).toEqual(['another']);
    expect(byId(r, 'undo-go')).toBeUndefined();
    expect(title(r)).not.toBe('Alpha Noodle Soup');
    await wait(6000);
    expect(saved(storage)).toHaveLength(1);
    await act(async () => r.unmount());
  });

  it('once the countdown ends, Undo is gone while Go saves', async () => {
    const base = storageWith({ revealPick: false });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const storage = {
      ...base,
      setItem: async (k: string, v: string) => {
        if (k === EVENTS_KEY) await gate;
        await base.setItem(k, v);
      },
    };
    const r = await render(storage as ReturnType<typeof memoryStorage>);
    await slide(r);
    await wait(5100);
    expect(byId(r, 'undo-go')).toBeUndefined();
    expect(texts(r)).toContain('Saving…');
    await act(async () => release());
    for (let i = 0; i < 5; i += 1) await act(async () => undefined);
    expect(saved(base)).toHaveLength(1);
    expect(byId(r, 'did-you-eat')).toBeDefined();
    await act(async () => r.unmount());
  });

  it('a failed Go save is shown, not dropped, and the stub comes back', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const base = storageWith({ revealPick: false });
    const storage = {
      ...base,
      setItem: async (k: string, v: string) => {
        if (k === EVENTS_KEY) throw new Error('disk full');
        await base.setItem(k, v);
      },
    };
    const r = await render(storage as ReturnType<typeof memoryStorage>);
    await slide(r);
    await wait(5100);
    expect(alert).toHaveBeenCalledWith('Could not save', expect.stringContaining('Lunch was not set'));
    expect(byId(r, 'undo-go')).toBeUndefined();
    expect(byId(r, 'go')).toBeDefined();
    alert.mockRestore();
    await act(async () => r.unmount());
  });

  it('leaving the screen during the countdown records nothing', async () => {
    const storage = storageWith({ revealPick: false });
    const r = await render(storage);
    await slide(r);
    await act(async () => r.unmount());
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(saved(storage)).toHaveLength(0);
  });
});

describe('daily reveal', () => {
  it('starts face down, and turning it over shows the ticket and remembers the window', async () => {
    const storage = storageWith({});
    const r = await render(storage);
    expect(texts(r)).toContain('Your pick is ready');
    for (const name of ['Alpha Noodle Soup', 'Alpha Kitchen']) expect(everything(r)).not.toContain(name);
    expect(byId(r, 'another')).toBeUndefined();
    await press(r, 'turn-over');
    await wait(700);
    expect(title(r)).toBe('Alpha Noodle Soup');
    expect(JSON.parse(storage.data[SETTINGS_KEY]).revealedWindow).toBe(WK);
    await act(async () => r.unmount());

    // Reopening the same lunch keeps it face up.
    const again = await render(storage);
    expect(title(again)).toBe('Alpha Noodle Soup');
    await act(async () => again.unmount());
  });
});

describe('announced pick', () => {
  it('opens on the dish the reminder named when it is still a candidate', async () => {
    // Without an announcement the first pick is dish 10 at Alpha Kitchen (most familiar).
    const plain = await render(storageWith({ revealPick: false }));
    expect(texts(plain)).toContain('Alpha Noodle Soup');
    await act(async () => plain.unmount());

    const storage = storageWith({ revealPick: false }, { [ANNOUNCED_KEY]: JSON.stringify({ [WK]: '13@Gamma Grill' }) });
    const r = await render(storage);
    expect(texts(r)).toContain('Delta Taco Plate');
    expect(texts(r)).toContain('Gamma Grill');
    await act(async () => r.unmount());
  });
});
