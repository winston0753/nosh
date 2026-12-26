/** The three screens: what they ask, what they save, how they fail, and that a small phone and VoiceOver can use them. */

import React from 'react';
import { AccessibilityInfo, StyleSheet, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { ServerError } from '../api';
import FoodLimits from '../FoodLimits';
import PriceLimit from '../PriceLimit';
import SignIn from '../SignIn';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));

let screen: ReactTestRenderer | null = null;
let said: jest.SpyInstance;
const logs: jest.SpyInstance[] = [];
beforeEach(() => {
  jest.useFakeTimers();
  said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  for (const how of ['log', 'warn', 'info'] as const) logs.push(jest.spyOn(console, how).mockImplementation(() => undefined));
});
afterEach(async () => {
  await act(async () => screen?.unmount());
  screen = null;
  // Nothing typed is logged, and nothing else either.
  for (const log of logs.splice(0)) expect(log).not.toHaveBeenCalled();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function show(element: React.ReactElement) {
  await act(async () => {
    screen = create(element);
  });
}
const root = () => (screen as ReactTestRenderer).root;
const at = (testID: string) => root().find((n) => n.props.testID === testID && (n.props.onPress !== undefined || n.props.onChangeText !== undefined));
const has = (testID: string) => root().findAll((n) => n.props.testID === testID).length > 0;
const words = () => root().findAllByType(Text).map((n) => [n.props.children].flat(9).filter((x) => typeof x === 'string' || typeof x === 'number').join('')).join('|');
/** As a finger would: a button that is off does nothing. */
const press = (testID: string) =>
  act(async () => {
    const n = at(testID);
    if (!n.props.disabled) n.props.onPress?.();
  });
const type = (testID: string, text: string) => act(async () => (at(testID).props.onChangeText as (t: string) => void)(text));
const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

/** Every button and field: at least 44 high, and with words for VoiceOver. */
function usable() {
  const parts = root().findAll((n: ReactTestInstance) => typeof n.type !== 'string' && n.props.testID !== undefined && (typeof n.props.onPress === 'function' || n.type === TextInput));
  expect(parts.length).toBeGreaterThan(0);
  for (const n of parts) {
    const raw = typeof n.props.style === 'function' ? (n.props.style as (s: object) => object)({ pressed: false }) : n.props.style;
    const { height, minHeight } = (StyleSheet.flatten(raw as object) ?? {}) as { height?: number; minHeight?: number };
    if (raw) expect(Number(height ?? minHeight ?? 0)).toBeGreaterThanOrEqual(44);
    const text = n.findAllByType(Text).length > 0;
    expect(Boolean(n.props.accessibilityLabel) || Boolean(n.props.label) || text).toBe(true);
  }
}

describe('sign in', () => {
  const start = async (more: Partial<React.ComponentProps<typeof SignIn>> = {}) => {
    const onSend = jest.fn(async (_: string) => undefined);
    const onVerify = jest.fn(async (_: string, __: string) => undefined);
    await show(<SignIn onSend={onSend} onVerify={onVerify} {...more} />);
    return { onSend, onVerify };
  };

  it('sends the code to the address without spaces, then checks it', async () => {
    const { onSend, onVerify } = await start();
    usable();
    await type('email', ' me@example.com ');
    await press('send-code');
    expect(onSend).toHaveBeenCalledWith('me@example.com');
    expect(words()).toContain('me@example.com');
    usable();
    await type('code', '123 456');
    await press('check-code');
    expect(onVerify).toHaveBeenCalledWith('me@example.com', '123456');
  });
  it('asks for a whole address and a whole code before it bothers the server', async () => {
    const { onSend, onVerify } = await start();
    await type('email', 'me@');
    await press('send-code');
    expect(onSend).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledWith(expect.stringContaining('whole email address'));
    await type('email', 'me@example.com');
    await press('send-code');
    await type('code', '12');
    await press('check-code');
    expect(onVerify).not.toHaveBeenCalled();
    expect(words()).toContain('6 numbers');
  });
  it('sends a new code only after a minute', async () => {
    const { onSend } = await start();
    await type('email', 'me@example.com');
    await press('send-code');
    expect(words()).toContain('Send a new code in 60 s');
    await pass(59_000);
    await press('resend');
    expect(onSend).toHaveBeenCalledTimes(1);
    await pass(1000);
    await press('resend');
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(words()).toContain('in 60 s');
  });
  it.each([
    [{ status: 429 }, 'Too many tries'],
    [new TypeError('Network request failed'), 'could not reach'],
    [{ status: 500 }, 'Try again in a minute'],
    [{ status: 422 }, 'Check the email address'],
  ])('says plainly why no code was sent', async (error, text) => {
    await start({ onSend: () => Promise.reject(error) });
    await type('email', 'me@example.com');
    await press('send-code');
    expect(words()).toContain(text);
    expect(has('code')).toBe(false);
  });
  it('says that a code was wrong, and lets another address be used', async () => {
    await start({ onVerify: () => Promise.reject({ status: 403, message: 'Token has expired or is invalid' }) });
    await type('email', 'me@example.com');
    await press('send-code');
    await type('code', '123456');
    await press('check-code');
    expect(words()).toContain('That code did not work');
    expect(words()).not.toContain('Token');
    await press('other-email');
    expect(at('email').props.value).toBe('me@example.com');
    expect(words()).not.toContain('did not work');
  });
  it('sends once on a double tap', async () => {
    let done = () => undefined as void;
    const onSend = jest.fn(() => new Promise<void>((ok) => (done = ok)));
    await start({ onSend });
    await type('email', 'me@example.com');
    const tap = at('send-code').props.onPress as () => void;
    await act(async () => {
      tap();
      tap();
    });
    expect(onSend).toHaveBeenCalledTimes(1);
    await act(async () => done());
  });
});

describe('food limits', () => {
  it('has the seven limits, the note about allergies, and no promise', async () => {
    await show(<FoodLimits value={[]} onDone={jest.fn()} />);
    usable();
    expect(root().findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'checkbox')).toHaveLength(7);
    expect(words()).toContain('If you have an allergy, always check with the restaurant.');
    expect(words()).toContain('I eat everything');
  });
  it('gives the chosen ones in one order, also when a tap is taken back', async () => {
    const onDone = jest.fn();
    await show(<FoodLimits value={['spicy']} onDone={onDone} />);
    for (const id of ['pork', 'meat_and_fish', 'beef', 'beef']) await press(`limit-${id}`);
    expect(at('limit-pork').props.accessibilityState).toMatchObject({ checked: true });
    await press('limits-done');
    expect(onDone).toHaveBeenCalledWith(['meat_and_fish', 'pork', 'spicy']);
  });
  it('stays, with the choice, when it could not be saved', async () => {
    await show(<FoodLimits value={[]} editing onDone={() => Promise.reject(new ServerError('offline', 'network', null, 'x'))} />);
    await press('limit-dairy');
    await press('limits-done');
    expect(words()).toContain('Check your connection');
    expect(said).toHaveBeenCalled();
    expect(at('limit-dairy').props.accessibilityState).toMatchObject({ checked: true, disabled: false });
  });
});

describe('price limit', () => {
  it('starts at $25 and gives cents, or null for any price', async () => {
    const onDone = jest.fn();
    await show(<PriceLimit onDone={onDone} />);
    usable();
    expect(at('price-2500').props.accessibilityState).toMatchObject({ checked: true });
    expect(['$15', '$20', '$25', '$30', '$40', 'Any price'].every((t) => words().includes(t))).toBe(true);
    await press('price-done');
    await press('price-any');
    await press('price-done');
    expect(onDone.mock.calls).toEqual([[2500], [null]]);
  });
  it('opens on the saved limit', async () => {
    await show(<PriceLimit value={null} editing onDone={jest.fn()} />);
    expect(at('price-any').props.accessibilityState).toMatchObject({ checked: true });
  });
});
