/** Home of the personal app: Map, Today and You on one screen (D065). */

import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';
import HomeScreen from '../../src/personal/home/HomeScreen';
import { usePersonal } from '../../src/personal/PersonalProvider';

export default function PersonalHome() {
  const { settings } = usePersonal();
  const { reminder, ask, arrive, previewed } = useLocalSearchParams<{
    reminder?: string;
    ask?: string;
    arrive?: string;
    previewed?: string;
  }>();
  if (!settings.onboarded) return <Redirect href="/personal/onboarding" />;
  return <HomeScreen openToday={reminder} askAbout={ask} arrive={arrive === '1'} previewed={previewed} />;
}
