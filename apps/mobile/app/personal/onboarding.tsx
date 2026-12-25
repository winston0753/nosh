/**
 * Onboarding (D067): the first run, `mode=edit` for "Change pinned dishes" on You, and
 * `mode=preview` for "Replay onboarding" under Developer, which changes nothing.
 */

import { Redirect, router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { findArea } from '../../src/personal/area/phone';
import { mapTestEnabled } from '../../src/personal/mapTest/enabled';
import { syncReminder } from '../../src/personal/notifications';
import OnboardingFlow from '../../src/personal/onboarding/OnboardingFlow';
import OnboardingPreview from '../../src/personal/onboarding/OnboardingPreview';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { useAccount } from '../../src/personal/source';

export default function OnboardingScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { data } = usePersonal();
  const account = useAccount();
  if (!data.ok) return null;
  if (mode === 'preview') {
    if (!mapTestEnabled || account) return <Redirect href="/personal" />; // never the real one by mistake
    const close = () => router.dismissTo({ pathname: '/personal', params: { previewed: String(Date.now()) } });
    return <OnboardingPreview onClose={close} />;
  }
  const editing = mode === 'edit';
  return (
    <OnboardingFlow
      data={data.data}
      editing={editing}
      remind={(reminder) => syncReminder(reminder, true)}
      locate={(ready, places) => findArea(ready, places, true)}
      onDone={() => (editing ? router.back() : router.replace({ pathname: '/personal', params: { arrive: '1' } }))}
      onCancel={() => router.back()}
    />
  );
}
