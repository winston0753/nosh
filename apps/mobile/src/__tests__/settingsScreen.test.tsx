/**
 * Settings: deleting the account, and the privacy policy link (D061).
 */

import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import SettingsScreen from '../../app/(app)/settings';
import { NoshClient } from '../api/client';
import PrivacyPolicyLink from '../components/PrivacyPolicyLink';
import { readPrivacyPolicyUrl } from '../privacyPolicy';

const mockClient = { deleteMyAccount: jest.fn(), deleteMyProductData: jest.fn() };
const mockSignOut = jest.fn();

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));
jest.mock('../hooks/useAuth', () => ({
  useAuth: () => ({ client: mockClient, signOut: mockSignOut }),
}));

const POLICY = 'https://policy.example/privacy';
let alert: jest.SpyInstance;
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  jest.clearAllMocks();
  mockClient.deleteMyAccount.mockResolvedValue(undefined);
  mockSignOut.mockResolvedValue(undefined);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  alert.mockRestore();
});

/** Presses "Delete my account" and returns the confirmation's buttons. */
async function openConfirmation(): Promise<AlertButton[]> {
  await act(async () => {
    renderer = create(<SettingsScreen />);
  });
  await act(async () => renderer!.root.findByProps({ testID: 'delete-account' }).props.onPress!());
  return alert.mock.calls[0][2] as AlertButton[];
}

const confirm = (buttons: AlertButton[]) => buttons.find((b) => b.style === 'destructive')!.onPress!;

test('nothing is deleted until the user confirms', async () => {
  const buttons = await openConfirmation();
  expect(buttons.map((b) => b.style)).toEqual(['cancel', 'destructive']);
  expect(mockClient.deleteMyAccount).not.toHaveBeenCalled();
});

test('confirming deletes the account, signs out and returns to sign-in', async () => {
  const buttons = await openConfirmation();
  await act(async () => confirm(buttons)());
  expect(mockClient.deleteMyAccount).toHaveBeenCalledTimes(1);
  expect(mockClient.deleteMyProductData).not.toHaveBeenCalled();
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(router.replace).toHaveBeenCalledWith('/(auth)/sign-in');
});

test('a sign-out error after deletion is not reported as a failed deletion', async () => {
  mockSignOut.mockRejectedValueOnce(new Error('offline'));
  const buttons = await openConfirmation();
  await act(async () => confirm(buttons)());
  expect(alert).toHaveBeenCalledTimes(1); // only the confirmation
  expect(router.replace).toHaveBeenCalledWith('/(auth)/sign-in');
});

test.each([
  [{ code: 'account_deletion_unavailable', status: 503 }, /Nothing was deleted/],
  [{ code: 'identity_deletion_failed', status: 502 }, /again to finish/],
  [{ code: 'unauthenticated', status: 401 }, /Sign in again/],
  [{}, /could not confirm/],
])('failure %p keeps the user signed in, explains, and can be retried', async (fields, message) => {
  mockClient.deleteMyAccount.mockRejectedValueOnce(Object.assign(new Error('x'), fields));
  const buttons = await openConfirmation();
  await act(async () => confirm(buttons)());
  expect(alert.mock.calls[1][1]).toMatch(message);
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();

  await act(async () => confirm(buttons)());
  expect(mockClient.deleteMyAccount).toHaveBeenCalledTimes(2);
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

test('a second confirmation while deleting sends one request', async () => {
  let finish!: () => void;
  mockClient.deleteMyAccount.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const press = confirm(await openConfirmation());
  await act(async () => {
    press();
    press();
  });
  expect(renderer!.root.findByProps({ testID: 'delete-account' }).props.disabled).toBe(true);
  await act(async () => finish());
  expect(mockClient.deleteMyAccount).toHaveBeenCalledTimes(1);
});

test('the client sends DELETE /v1/me/account', async () => {
  globalThis.fetch = jest.fn(async () => ({ ok: true, status: 204 })) as unknown as typeof fetch;
  await new NoshClient('token').deleteMyAccount();
  const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
  expect(url).toMatch(/\/v1\/me\/account$/);
  expect(init.method).toBe('DELETE');
});

test('only an https address counts as a privacy policy', () => {
  expect(readPrivacyPolicyUrl(` ${POLICY} `)).toBe(POLICY);
  for (const value of [undefined, '', '  ', 'http://policy.example', 'policy.example', 'https://']) {
    expect(readPrivacyPolicyUrl(value)).toBeNull();
  }
});

test('the privacy link opens the policy, and is absent when no address is set', async () => {
  await act(async () => {
    renderer = create(<PrivacyPolicyLink url={POLICY} />);
  });
  await act(async () => renderer!.root.findByProps({ accessibilityRole: 'link' }).props.onPress!());
  expect(Linking.openURL).toHaveBeenCalledWith(POLICY);

  await act(async () => renderer!.update(<PrivacyPolicyLink url={null} />));
  expect(renderer!.toJSON()).toBeNull();
});
