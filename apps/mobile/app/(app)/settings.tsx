import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { accountDeletionErrorMessage } from '../../src/auth/accountDeletion';
import PrivacyPolicyLink from '../../src/components/PrivacyPolicyLink';
import { useAuth } from '../../src/hooks/useAuth';

export default function SettingsScreen() {
  const { signOut, client } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const handleSignOut = () => {
    Alert.alert('Sign out', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await signOut();
          router.replace('/(auth)/sign-in');
        },
      },
    ]);
  };

  const handleDeleteData = () => {
    Alert.alert(
      'Delete Nosh data',
      'This removes your meal schedule, place history, and visit records ' +
        'from Nosh. ' +
        'Your account sign-in is not affected. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete my data',
          style: 'destructive',
          onPress: async () => {
            try {
              await client?.deleteMyProductData();
              await signOut();
              router.replace('/(auth)/sign-in');
            } catch {
              Alert.alert('Error', 'Could not delete data. Please try again.');
            }
          },
        },
      ],
    );
  };

  const deleteAccount = async () => {
    if (!client || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await client.deleteMyAccount();
    } catch (error) {
      Alert.alert('Account not deleted', accountDeletionErrorMessage(error));
      return;
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
    // The account is gone, so leave even if clearing the session reports an error.
    await signOut().catch(() => undefined);
    router.replace('/(auth)/sign-in');
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your Nosh data and your sign-in. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete my account', style: 'destructive', onPress: deleteAccount },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.sectionTitle}>Meals</Text>
        <TouchableOpacity style={styles.row} onPress={() => router.push('/(app)/schedule')}>
          <Text style={styles.rowText}>Meal times and budget</Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Account</Text>
        <View style={styles.row}>
          <Text style={styles.note}>
            Nosh stores your meal schedule, place history, and visit confirmations. Your current
            location is used only to find nearby places and is never stored or logged.
          </Text>
        </View>
        <PrivacyPolicyLink style={styles.row} textStyle={styles.rowText} />

        <TouchableOpacity style={[styles.row, styles.danger]} onPress={handleSignOut}>
          <Text style={styles.dangerText}>Sign out</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.row, styles.danger]} onPress={handleDeleteData}>
          <Text style={styles.dangerText}>Delete my Nosh data</Text>
          <Text style={styles.dangerNote}>
            Removes Nosh data only. Your sign-in account is not deleted.
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.row, styles.danger]}
          onPress={handleDeleteAccount}
          disabled={deleting}
          testID="delete-account"
        >
          <Text style={styles.dangerText}>{deleting ? 'Deleting…' : 'Delete my account'}</Text>
          <Text style={styles.dangerNote}>Removes your Nosh data and your sign-in.</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fafafa' },
  scroll: { padding: 24, gap: 8 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#888',
    marginTop: 16,
    marginBottom: 4,
  },
  row: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
  },
  rowText: { fontSize: 16, color: '#111' },
  note: { fontSize: 14, color: '#666', lineHeight: 20 },
  danger: { marginTop: 8 },
  dangerText: { fontSize: 16, color: '#f44336', fontWeight: '500' },
  dangerNote: { fontSize: 12, color: '#888', marginTop: 4 },
});
