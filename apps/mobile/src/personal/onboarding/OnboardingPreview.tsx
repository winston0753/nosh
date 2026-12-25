/**
 * Onboarding as a new user sees it, for looking at on a phone that is already set
 * up.  It runs against storage that exists only in memory, and never reaches the
 * notification code, so nothing on the phone changes.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Area } from '../area/areas';
import type { Found } from '../area/phone';
import { memoryStorage } from '../events';
import HomeScreen from '../home/HomeScreen';
import PillButton from '../home/PillButton';
import { PersonalProvider, usePersonal } from '../PersonalProvider';
import { TAB_BAR } from '../taste/layout';
import { CREAM, INK } from '../taste/theme';
import OnboardingFlow from './OnboardingFlow';

/** What stands in for asking iOS and scheduling: nothing happens, and it counts as allowed. */
const pretend = async () => true;
const pretendPlace = async (ready: readonly Area[]): Promise<Found> => ({ kind: 'found', here: ready[0], use: ready[0] });

export default function OnboardingPreview({ onClose }: { onClose: () => void }) {
  const { data } = usePersonal();
  const [sandbox] = useState(() => memoryStorage());
  return (
    <PersonalProvider data={data} storage={sandbox}>
      <Steps onClose={onClose} />
    </PersonalProvider>
  );
}

function Steps({ onClose }: { onClose: () => void }) {
  const { data, ready } = usePersonal();
  const insets = useSafeAreaInsets();
  const [landed, setLanded] = useState(false);
  if (!ready || !data.ok) return null;
  if (!landed) return <OnboardingFlow data={data.data} editing={false} remind={pretend} locate={pretendPlace} onDone={() => setLanded(true)} />;
  return (
    <View style={styles.fill}>
      <View style={styles.fill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="preview-home">
        <HomeScreen arrive />
      </View>
      {/* Only a look: the buttons of the real home would open real settings and apps, by touch or by VoiceOver. */}
      <Pressable style={StyleSheet.absoluteFill} accessible={false} testID="preview-shield" />
      <View style={[styles.bar, { top: insets.top + TAB_BAR + 16 }]} pointerEvents="box-none">
        <PillButton label="Finish preview" fill={INK} ink={CREAM} height={48} size={19} onPress={onClose} testID="preview-finish" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
