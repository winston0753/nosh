/** Home of the personal app: Map, Today and You on one screen (D065). */

import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';
import HomeScreen from '../../src/personal/home/HomeScreen';
import { usePersonal } from '../../src/personal/PersonalProvider';

export default function PersonalHome() {
  const { settings } = usePersonal();
  const { reminder } = useLocalSearchParams<{ reminder?: string }>();
  if (!settings.onboarded) return <Redirect href="/personal/onboarding" />;
  return <HomeScreen openToday={reminder} />;
}
