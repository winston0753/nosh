/** What You has only with an account: the limits and the lunch time, and the ways to leave. */

import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';
import { accountDeletionErrorMessage } from '../auth/accountDeletion';
import { Button, Heading } from '../personal/components/Ui';
import { formatMinutes } from '../personal/data';
import LunchTimeSheet from '../personal/home/LunchTimeSheet';
import { limitList } from '../personal/limits';
import { LUNCH_FIRST_SLOT } from '../personal/mealWindow';
import { INK, RED_TEXT, SOFT } from '../personal/taste/theme';
import Txt from '../personal/taste/Txt';
import { saveProblem, sortError } from './api';
import type { Account } from './ServerContext';
import { limitText } from './toCandidate';

export const ABOUT =
  'Your lunches, dishes and limits are kept in your account on Nosh’s server. Your position never leaves the phone. The server gets your lunch area and the restaurant chosen for you, which hint at where you are.';

/** On signing out, while an answer waits on this phone (D078). */
const UNSENT_STAYS = 'Your lunches stay in your account. An answer has not been sent yet. It stays on this phone, and Nosh sends it when you sign in here again.';

/** Instead of the words for an empty journal, while it may not be empty. */
export const JOURNAL_WORDS = {
  ready: null,
  loading: 'Getting your lunches.',
  missing: 'They are safe in your account. Check your connection and try again.',
} as const;

const OSM = 'Some opening hours © OpenStreetMap contributors, available under the Open Database License: openstreetmap.org/copyright';
/** Some of the server's opening hours come from OpenStreetMap, whatever the bundled data says. */
export const withMapCredit = (credits: readonly string[] = []) => (credits.some((c) => /openstreetmap/i.test(c)) ? credits : [...credits, OSM]);

export function AccountLimits({ account: { settings, retry } }: { account: Account }) {
  const { foodLimits, priceLimitCents, lunchMinute, saveTime } = settings;
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!foodLimits || priceLimitCents === undefined || lunchMinute === undefined) {
    return (
      <>
        <Heading>Your limits</Heading>
        <Txt style={styles.body}>{settings.error ? 'Your limits could not be loaded.' : 'One moment.'}</Txt>
        {!!settings.error && <Button label="Try again" onPress={retry} testID="limits-again" />}
      </>
    );
  }
  const change = async (minute: number) => {
    setBusy(true);
    await saveTime(minute).catch((e) => Alert.alert(...saveProblem(e)));
    setBusy(false);
  };
  return (
    <>
      <Heading>When you eat lunch</Heading>
      <Txt style={styles.body} testID="lunch-time">
        {busy ? 'Saving…' : formatMinutes(lunchMinute)}
      </Txt>
      <Txt style={styles.hint}>Picks are open at this time, every day.</Txt>
      <Button label="Change lunch time" disabled={busy} onPress={() => setChoosing(true)} testID="change-time" />
      <LunchTimeSheet
        visible={choosing} title="Lunch at" isToday={false} minute={lunchMinute} earliest={LUNCH_FIRST_SLOT} onClose={() => setChoosing(false)} onChange={change}
      />

      <Heading>Most a dish may cost</Heading>
      <Txt style={styles.body} testID="price-now">
        {limitText(priceLimitCents)}
      </Txt>
      <Button label="Change price limit" onPress={() => router.push({ pathname: '/personal/account', params: { edit: 'price' } })} testID="change-price" />

      <Heading>What you don’t eat</Heading>
      <Txt style={styles.body} testID="limits-now">
        {limitList(foodLimits) || 'Nothing. You eat everything.'}
      </Txt>
      <Button label="Change what you don’t eat" onPress={() => router.push({ pathname: '/personal/account', params: { edit: 'food' } })} testID="change-limits" />
    </>
  );
}

const eraseProblem = (e: unknown) =>
  sortError(e).kind === 'signed_out' ? 'Your sign-in has expired. Sign in again, then erase your data.' : 'Nosh could not confirm that your data was erased. Check your connection and try again. Doing it twice does no harm.';

export function AccountLeave({ account }: { account: Account }) {
  const [busy, setBusy] = useState<string | null>(null);
  const ask = (title: string, words: string, label: string, work: () => Promise<void>, problem: (e: unknown) => string) =>
    Alert.alert(title, words, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: label,
        style: 'destructive',
        onPress: async () => {
          setBusy(label);
          try {
            await work();
          } catch (e) {
            Alert.alert('Something went wrong', problem(e));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  const row = (label: string, id: string, onPress: () => void, red = true) => (
    <Pressable onPress={onPress} disabled={busy !== null} accessibilityRole="button" accessibilityState={{ disabled: busy !== null }} style={styles.row} testID={id}>
      <Txt w="bold" style={[styles.rowText, red && styles.red]}>
        {label}
      </Txt>
    </Pressable>
  );
  return (
    <>
      <Heading>Your account</Heading>
      {busy !== null && <Txt style={styles.body}>One moment.</Txt>}
      {row('Sign out', 'sign-out', () =>
        ask('Sign out?', account.unsent ? UNSENT_STAYS : 'Your lunches stay in your account.', 'Sign out', account.signOut, () => 'Please try again.'), false)}
      {row('Erase my data', 'erase-data', () =>
        ask(
          'Erase my data',
          'This removes your lunches, dishes and limits from Nosh’s server and from this phone, and signs you out. Your sign-in stays, so you can start over. It cannot be undone.',
          'Erase', account.eraseData, eraseProblem,
        ))}
      {row('Delete my account', 'delete-account', () =>
        ask(
          'Delete my account',
          'This removes your sign-in and everything in your account, from Nosh’s server and from this phone. It cannot be undone.',
          'Delete', account.deleteAccount, accountDeletionErrorMessage,
        ))}
    </>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 21, color: INK },
  hint: { fontSize: 13.5, lineHeight: 18, color: SOFT },
  row: { minHeight: 44, justifyContent: 'center' },
  rowText: { fontSize: 15, color: INK },
  red: { color: RED_TEXT },
});
