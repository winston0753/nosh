/** Sign-in by emailed code.  It only asks: sending and checking the code is AuthProvider's work.  Nothing typed is logged. */

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput } from 'react-native';
import PrivacyPolicyLink from '../components/PrivacyPolicyLink';
import BigBar from '../personal/home/BigBar';
import { CREAM, INK, SOFT } from '../personal/taste/theme';
import Txt, { useFace } from '../personal/taste/Txt';
import Page, { useSave } from './Page';

export const RESEND_SECONDS = 60;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^\d{6,10}$/;
const NO_CONNECTION = 'Nosh could not reach the sign-in service. Check your connection and try again.';
const TOO_MANY = 'Too many tries. Wait a minute, then try again.';

/** The sign-in service gives 0, or no number, when it could not be reached. */
const statusOf = (e: unknown) => (typeof e === 'object' && e !== null && 'status' in e ? Number((e as { status?: number }).status) || 0 : 0);

export function sendProblem(e: unknown): string {
  const status = statusOf(e);
  if (status === 429) return TOO_MANY;
  if (status === 0) return NO_CONNECTION;
  return status < 500 ? 'The code could not be sent. Check the email address.' : 'The code could not be sent. Try again in a minute.';
}

export function codeProblem(e: unknown): string {
  const status = statusOf(e);
  if (status === 429) return TOO_MANY;
  if (status === 0) return NO_CONNECTION;
  return status < 500 ? 'That code did not work. Check it, or get a new one.' : 'The code could not be checked. Try again in a minute.';
}

interface Props {
  /** AuthProvider's `requestEmailCode`. */
  onSend: (email: string) => Promise<void>;
  /** AuthProvider's `verifyEmailCode`.  Once it worked, the app moves on by itself. */
  onVerify: (email: string, code: string) => Promise<void>;
  /** Where there is something to go back to. */
  onBack?: () => void;
}

export default function SignIn({ onSend, onVerify, onBack }: Props) {
  const face = useFace('semibold');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  /** Where the last code went. */
  const [sent, setSent] = useState<{ to: string; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const sending = useSave(sendProblem);
  const checking = useSave(codeProblem);
  const busy = sending.busy || checking.busy;
  const left = sent ? Math.max(0, Math.ceil(RESEND_SECONDS - (now - sent.at) / 1000)) : 0;

  const counting = sent !== null && left > 0;
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);

  const send = async (to: string) => {
    if (busy) return;
    checking.clear();
    if (!EMAIL.test(to)) {
      sending.fail('Type your whole email address, like name@example.com.');
      return;
    }
    if (await sending.save(() => onSend(to))) {
      const at = Date.now();
      setNow(at);
      setSent({ to, at });
      setCode('');
    }
  };
  const check = () => {
    if (busy || !sent) return;
    sending.clear();
    const digits = code.replace(/\s/g, '');
    if (!CODE.test(digits)) {
      checking.fail('Type the code from the email: 6 numbers or more.');
      return;
    }
    checking.save(() => onVerify(sent.to, digits));
  };
  const change = () => {
    setSent(null);
    sending.clear();
    checking.clear();
  };

  const error = sending.error ?? checking.error;
  if (!sent) {
    return (
      <Page title="Sign in to Nosh" words="Nosh emails you a code. There is no password." onBack={onBack} busy={busy} error={error} testID="sign-in">
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="name@example.com"
          placeholderTextColor={SOFT}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          keyboardType="email-address"
          returnKeyType="send"
          onSubmitEditing={() => send(email.trim())}
          style={[styles.input, face]}
          accessibilityLabel="Email address"
          testID="email"
        />
        <BigBar label={busy ? 'Sending…' : 'Email me a code'} fill={INK} ink={CREAM} disabled={busy} onPress={() => send(email.trim())} testID="send-code" />
        <PrivacyPolicyLink style={styles.link} textStyle={styles.linkText} />
      </Page>
    );
  }
  return (
    <Page title="Check your email" words={`The code went to ${sent.to}. It can take a minute.`} onBack={change} busy={busy} error={error} testID="sign-in-code">
      <TextInput
        value={code}
        onChangeText={setCode}
        placeholder="Code"
        placeholderTextColor={SOFT}
        autoFocus
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        keyboardType="number-pad"
        maxLength={14}
        style={[styles.input, styles.code, face]}
        accessibilityLabel="Code from the email"
        testID="code"
      />
      <BigBar label={checking.busy ? 'Checking…' : 'Sign in'} fill={INK} ink={CREAM} disabled={busy} onPress={check} testID="check-code" />
      <Pressable
        onPress={() => send(sent.to)}
        disabled={busy || left > 0}
        style={styles.link}
        accessibilityRole="button"
        accessibilityLabel={left > 0 ? `Send a new code, in ${left} seconds` : 'Send a new code'}
        accessibilityState={{ disabled: busy || left > 0 }}
        testID="resend"
      >
        <Txt w="semibold" style={[styles.linkText, left > 0 && styles.later]}>
          {left > 0 ? `Send a new code in ${left} s` : 'Send a new code'}
        </Txt>
      </Pressable>
      <Pressable onPress={change} disabled={busy} style={styles.link} accessibilityRole="button" testID="other-email">
        <Txt w="semibold" style={styles.linkText}>
          Use another email
        </Txt>
      </Pressable>
    </Page>
  );
}

const styles = StyleSheet.create({
  input: { height: 56, borderRadius: 28, borderWidth: 2, borderColor: INK, backgroundColor: '#ffffff', paddingHorizontal: 20, fontSize: 18, color: INK, marginBottom: 12 },
  code: { fontSize: 24, letterSpacing: 4 },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 16, color: INK, textDecorationLine: 'underline', textAlign: 'center' },
  later: { color: SOFT, textDecorationLine: 'none' },
});
