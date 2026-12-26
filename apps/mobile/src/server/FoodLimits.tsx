/** "Anything you don't eat?" (D063): seven limits, no allergy setting and no allergy promise. */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import BigBar from '../personal/home/BigBar';
import { Check } from '../personal/home/icons';
import { CREAM, INK, ORANGE, RULE, SOFT } from '../personal/taste/theme';
import Txt from '../personal/taste/Txt';
import { saveProblem } from './api';
import Page, { useSave } from './Page';
import type { FoodLimit } from './types';

const LIMITS: readonly { id: FoodLimit; label: string; note?: string }[] = [
  { id: 'meat_and_fish', label: 'Meat and fish', note: 'Vegetarian' },
  { id: 'pork', label: 'Pork' },
  { id: 'beef', label: 'Beef' },
  { id: 'fish', label: 'Fish' },
  { id: 'shellfish', label: 'Shellfish' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'spicy', label: 'Spicy food' },
];

/** "Pork, Shellfish" */
export const limitList = (limits: readonly FoodLimit[]) => LIMITS.filter((l) => limits.includes(l.id)).map((l) => l.label).join(', ');

interface Props {
  value: readonly FoodLimit[];
  /** Changing the answer later, from You. */
  editing?: boolean;
  /** Saves, or goes on to the next question.  What it throws is shown as a plain sentence. */
  onDone: (limits: FoodLimit[]) => Promise<void> | void;
  onBack?: () => void;
}

export default function FoodLimits({ value, editing = false, onDone, onBack }: Props) {
  const [chosen, setChosen] = useState<readonly FoodLimit[]>(value);
  const { busy, error, save } = useSave((e) => saveProblem(e)[1]);
  const toggle = (id: FoodLimit) => setChosen((was) => (was.includes(id) ? was.filter((x) => x !== id) : [...was, id]));
  // Always in the same order, whatever was tapped first.
  const limits = LIMITS.map((l) => l.id).filter((id) => chosen.includes(id));
  return (
    <Page
      title="Anything you don’t eat?"
      words="Nosh leaves these out of every pick. Tap all that apply."
      onBack={onBack}
      busy={busy}
      error={error}
      testID="food-limits"
      footer={
        <BigBar
          label={editing ? 'Done' : limits.length ? `Leave out ${limits.length}` : 'I eat everything'}
          fill={INK} ink={CREAM} disabled={busy} onPress={() => save(() => onDone(limits))} testID="limits-done"
        />
      }
    >
      {LIMITS.map(({ id, label, note }) => {
        const on = chosen.includes(id);
        return (
          <Pressable
            key={id}
            onPress={() => toggle(id)}
            disabled={busy}
            style={styles.row}
            accessibilityRole="checkbox"
            accessibilityLabel={note ? `${label}, ${note.toLowerCase()}` : label}
            accessibilityState={{ checked: on, disabled: busy }}
            testID={`limit-${id}`}
          >
            <Txt w="bold" style={styles.label}>
              {label}
              {note && <Txt style={styles.note}>{`  ${note}`}</Txt>}
            </Txt>
            <View style={[styles.box, on && styles.boxOn]}>{on && <Check color="#ffffff" size={17} />}</View>
          </Pressable>
        );
      })}
      <Txt style={styles.care}>
        Nosh goes by how a dish is usually made. If you have an allergy, always check with the restaurant.
      </Txt>
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: RULE },
  label: { flex: 1, fontSize: 17.5, lineHeight: 23, color: INK },
  note: { fontSize: 15, color: SOFT },
  box: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: INK, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: ORANGE, borderColor: ORANGE },
  care: { fontSize: 14, lineHeight: 19, color: SOFT, marginTop: 12 },
});
