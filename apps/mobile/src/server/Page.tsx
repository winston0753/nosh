/** The frame of the account's screens in the taste map look: a title, words that scroll, and a button that stays. */

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chevron } from '../personal/home/icons';
import { CREAM, INK, RED_TEXT, SHEET, SOFT } from '../personal/taste/theme';
import Txt from '../personal/taste/Txt';

interface Props {
  title: string;
  words: string;
  onBack?: () => void;
  busy?: boolean;
  error: string | null;
  children: ReactNode;
  /** Stays at the bottom.  Leave it out where there is a keyboard, which would cover it. */
  footer?: ReactNode;
  testID: string;
}

export default function Page({ title, words, onBack, busy = false, error, children, footer, testID }: Props) {
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 12);
  return (
    <View style={[styles.page, { paddingTop: insets.top }]} testID={testID}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[styles.content, !footer && { paddingBottom: bottom + 12 }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {onBack && (
          <Pressable onPress={onBack} disabled={busy} style={styles.back} accessibilityRole="button" accessibilityLabel="Back" testID={`${testID}-back`}>
            <Chevron way="left" color={INK} size={12} weight={3} />
          </Pressable>
        )}
        <Txt w="display" style={[styles.title, !onBack && styles.first]} accessibilityRole="header">
          {title}
        </Txt>
        <Txt style={styles.words}>{words}</Txt>
        {children}
        {error !== null && !footer && <Problem text={error} />}
      </ScrollView>
      {footer && (
        <View style={[styles.footer, { paddingBottom: bottom }]}>
          {error !== null && <Problem text={error} />}
          {footer}
        </View>
      )}
    </View>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <Txt w="semibold" style={styles.error} accessibilityRole="alert" testID="problem">
      {text}
    </Txt>
  );
}

/**
 * One save at a time.  `explain` turns what went wrong into a plain sentence, which
 * VoiceOver reads out: on iOS it does not notice new words by itself.
 */
export function useSave(explain: (e: unknown) => string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const fail = useCallback((text: string) => {
    setError(text);
    AccessibilityInfo.announceForAccessibility(text);
  }, []);
  /** True once it worked. */
  const save = async (work: () => Promise<void> | void): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return here.current;
    } catch (e) {
      if (here.current) fail(explain(e));
      return false;
    } finally {
      running.current = false;
      if (here.current) setBusy(false);
    }
  };
  return { busy, error, save, fail, clear: () => setError(null) };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: SHEET },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  back: { width: 48, height: 48, marginLeft: -14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 32, lineHeight: 37, letterSpacing: -1, color: INK },
  first: { marginTop: 24 },
  words: { fontSize: 16, lineHeight: 22, color: SOFT, marginTop: 6, marginBottom: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 10, gap: 10, backgroundColor: CREAM },
  error: { fontSize: 15, lineHeight: 20, color: RED_TEXT, marginTop: 6 },
});
