/** What a new account is asked before its first pick, and what a new phone is asked for an account that has one. */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { findArea, type FindArea } from '../personal/area/phone';
import { useAreaSync } from '../personal/area/useAreaSync';
import type { KeyValueStorage, NoshEvent } from '../personal/events';
import { syncReminder } from '../personal/notifications';
import AreaStep from '../personal/onboarding/AreaStep';
import OnboardingFlow from '../personal/onboarding/OnboardingFlow';
import { usePersonal } from '../personal/PersonalProvider';
import { INK, REGION_FILL } from '../personal/taste/theme';
import Txt from '../personal/taste/Txt';
import type { PilotData } from '../personal/types';
import type { ServerApi } from './api';
import FoodLimits from './FoodLimits';
import { moveIn, phoneTimeZone, planMoveIn } from './moveInSteps';
import PriceLimit from './PriceLimit';
import type { FoodLimit } from './types';
import Wait from './Wait';

const locate: FindArea = (ready, places) => findArea(ready, places, true);
const NO_EVENTS: NoshEvent[] = [];

interface Props {
  api: ServerApi;
  userId: string;
  storage: KeyValueStorage;
  data: PilotData;
  /** Someone else, or this account before its data was deleted, already moved in from this phone: nothing of that comes along. */
  scratch: boolean;
  /** This account moved in before. */
  again: boolean;
  limits: readonly FoodLimit[];
  onDone: (asked: boolean) => Promise<void>;
}

/** Onboarding when the phone has none, then the two questions that only the server needs. */
export default function MoveIn({ api, userId, storage, data, scratch, again, limits, onDone }: Props) {
  const { settings, events, updateSettings } = usePersonal();
  // Kept, because onboarding marks the phone as done a moment before it ends.
  const [asked] = useState(scratch || !settings.onboarded);
  const [step, setStep] = useState<'dishes' | 'limits' | 'price'>(asked ? 'dishes' : 'limits');
  const [foodLimits, setFoodLimits] = useState(limits);
  const [price, setPrice] = useState<number | null | undefined>(undefined);
  // The pins on this phone were somebody else's, or were deleted.
  const [clean, setClean] = useState(!scratch || !settings.seeds.length);
  const clear = useRef(updateSettings);
  useEffect(() => {
    if (!clean) clear.current({ seeds: [] }).finally(() => setClean(true));
  }, [clean]);
  // So that the walk is known once the first pick is asked for.
  useAreaSync();

  if (!clean) return <Wait />;
  if (step === 'dishes') {
    return <OnboardingFlow data={data} editing={false} remind={(r) => syncReminder(r, true)} locate={locate} onDone={() => setStep('limits')} />;
  }
  if (step === 'limits') {
    return (
      <FoodLimits
        key="limits"
        value={foodLimits}
        onDone={(chosen) => {
          setFoodLimits(chosen);
          setStep('price');
        }}
      />
    );
  }
  return (
    <PriceLimit
      key="price"
      value={price}
      onBack={() => setStep('limits')}
      onDone={async (cents) => {
        setPrice(cents);
        const plan = planMoveIn({ settings, events: scratch ? NO_EVENTS : events, timeZone: phoneTimeZone(), foodLimits, priceLimitCents: cents });
        await moveIn(api, userId, plan, storage, again);
        await onDone(asked);
      }}
    />
  );
}

/** The account has everything; only this phone does not know where lunch is. */
export function WelcomeBack({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.back, { paddingTop: insets.top + 40 }]} testID="welcome-back">
      <Txt w="display" allowFontScaling={false} style={styles.title} accessibilityRole="header">
        {'Welcome\nback'}
      </Txt>
      <Txt w="semibold" style={styles.words}>
        Your dishes and your lunches are here. Nosh only needs to know where you eat.
      </Txt>
      <AreaStep height={276 + Math.max(insets.bottom, 12)} locate={locate} onNext={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  back: { flex: 1, paddingHorizontal: 24, gap: 14, backgroundColor: REGION_FILL['Curry and comfort'].fill },
  title: { fontSize: 60, lineHeight: 62, letterSpacing: -2.4, paddingBottom: 6, color: INK },
  words: { fontSize: 18, lineHeight: 24, color: INK },
});
