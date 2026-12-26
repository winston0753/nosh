/** The most a lunch dish may cost (D064).  A firm limit: only the user can raise it, for one lunch at a time. */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import BigBar from '../personal/home/BigBar';
import { CREAM, INK, ORANGE } from '../personal/taste/theme';
import Txt from '../personal/taste/Txt';
import { saveProblem } from './api';
import { DEFAULT_PRICE_CENTS } from './moveInSteps';
import Page, { useSave } from './Page';
import { limitText } from './toCandidate';

/** null: any price. */
export const PRICE_LIMITS: readonly (number | null)[] = [1500, 2000, 2500, 3000, 4000, null];

interface Props {
  /** null: any price. */
  value?: number | null;
  /** Changing the answer later, from You. */
  editing?: boolean;
  /** Saves, or goes on to the next question.  What it throws is shown as a plain sentence. */
  onDone: (cents: number | null) => Promise<void> | void;
  onBack?: () => void;
}

export default function PriceLimit({ value = DEFAULT_PRICE_CENTS, editing = false, onDone, onBack }: Props) {
  const [chosen, setChosen] = useState<number | null>(value);
  const { busy, error, save } = useSave((e) => saveProblem(e)[1]);
  return (
    <Page
      title="How much for lunch?"
      words="The most a dish may cost on the menu, before tax and tip. Nosh never goes over it by itself."
      onBack={onBack}
      busy={busy}
      error={error}
      testID="price-limit"
      footer={<BigBar label={editing ? 'Done' : 'Continue'} fill={INK} ink={CREAM} disabled={busy} onPress={() => save(() => onDone(chosen))} testID="price-done" />}
    >
      <View style={styles.grid} accessibilityRole="radiogroup">
        {PRICE_LIMITS.map((cents) => {
          const on = cents === chosen;
          return (
            <Pressable
              key={String(cents)}
              onPress={() => setChosen(cents)}
              disabled={busy}
              style={[styles.price, on && styles.on]}
              accessibilityRole="radio"
              accessibilityLabel={cents === null ? 'Any price' : `Up to ${limitText(cents)}`}
              accessibilityState={{ checked: on, disabled: busy }}
              testID={`price-${cents ?? 'any'}`}
            >
              <Txt w="display" allowFontScaling={false} style={[styles.amount, cents === null && styles.any]}>
                {limitText(cents)}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  price: { width: '48%', height: 84, borderRadius: 24, borderWidth: 2, borderColor: INK, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  // Ink on white with a thick orange edge: big words on orange would be too pale.
  on: { borderColor: ORANGE, borderWidth: 5 },
  amount: { fontSize: 34, lineHeight: 42, letterSpacing: -1, color: INK },
  any: { fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
});
