/**
 * The privacy policy's address, set at build time (D061).
 *
 * There is no default: until EXPO_PUBLIC_PRIVACY_POLICY_URL holds an https://
 * address, the app shows no link rather than one that leads nowhere.
 */

export function readPrivacyPolicyUrl(value: string | undefined): string | null {
  const url = value?.trim() ?? '';
  return /^https:\/\/[^\s/]+/i.test(url) ? url : null;
}

// Expo inlines EXPO_PUBLIC_* only for literal `process.env.NAME` references.
export const privacyPolicyUrl = readPrivacyPolicyUrl(process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL);

export const PRIVACY_POLICY_LABEL = 'Privacy policy';
