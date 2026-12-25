/** What stands on screen before there is an account to show: a wait, or why it does not go on. */

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import PillButton from '../personal/home/PillButton';
import { CREAM, INK, SHEET, SOFT } from '../personal/taste/theme';
import Txt from '../personal/taste/Txt';
import { sortError } from './api';
import { WAKING } from './screenToday';
import { describeProblem, SLOW_MS } from './useServerToday';

export default function Wait({ words }: { /** Instead of the ones for a wait on the server. */ words?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.page} testID="wait">
      <Txt w="display" style={styles.title} accessibilityRole="header">
        One moment
      </Txt>
      <Txt style={styles.words} accessibilityLiveRegion="polite">
        {words ?? (slow ? WAKING : 'Getting your lunches.')}
      </Txt>
      <ActivityIndicator color={INK} />
    </View>
  );
}

/** The account could not be loaded, and the phone has nothing to show instead. */
export function Failed({ error, onRetry, onSignOut }: { error: unknown; onRetry: () => void; onSignOut: () => void }) {
  const { kind, title, body } = describeProblem(sortError(error).kind === 'validation' ? 'server' : sortError(error).kind, false);
  const out = kind === 'signed_out';
  return (
    <View style={styles.page} testID="failed">
      <Txt w="display" style={styles.title} accessibilityRole="header">
        {title}
      </Txt>
      <Txt style={styles.words} accessibilityRole="alert">
        {body}
      </Txt>
      {!out && <PillButton label="Try again" fill={INK} ink={CREAM} onPress={onRetry} testID="try-again" />}
      <PillButton label={out ? 'Sign in again' : 'Sign out'} {...(out && { fill: INK })} ink={out ? CREAM : INK} onPress={onSignOut} testID="sign-out" />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 24, gap: 14, backgroundColor: SHEET },
  title: { fontSize: 32, lineHeight: 37, letterSpacing: -1, color: INK },
  words: { fontSize: 16.5, lineHeight: 23, color: SOFT },
});
