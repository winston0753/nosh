/** Sign-in with a user number, for a server that runs with AUTH_LOCAL_DEV=true.  Only in builds without Supabase settings. */

import React, { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import BigBar from '../personal/home/BigBar';
import { CREAM, INK, SOFT } from '../personal/taste/theme';
import { useFace } from '../personal/taste/Txt';
import Page, { useSave } from './Page';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default function DevSignIn({ onSignIn }: { onSignIn: (userId: string) => Promise<void> }) {
  const face = useFace('semibold');
  const [id, setId] = useState('');
  const { busy, error, save, fail } = useSave(() => 'Could not sign in. Try again.');
  const go = () => (UUID.test(id.trim()) ? save(() => onSignIn(id.trim())) : fail('Type a user number (a UUID).'));
  return (
    <Page title="Developer sign-in" words="This build has no sign-in service. It works only with a server on your own computer." busy={busy} error={error} testID="dev-sign-in">
      <TextInput
        value={id}
        onChangeText={setId}
        placeholder="User number"
        placeholderTextColor={SOFT}
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={go}
        style={[styles.input, face]}
        accessibilityLabel="User number"
        testID="user-id"
      />
      <BigBar label="Sign in" fill={INK} ink={CREAM} disabled={busy} onPress={go} testID="dev-go" />
    </Page>
  );
}

const styles = StyleSheet.create({
  input: { height: 56, borderRadius: 28, borderWidth: 2, borderColor: INK, backgroundColor: '#ffffff', paddingHorizontal: 20, fontSize: 15, color: INK, marginBottom: 12 },
});
