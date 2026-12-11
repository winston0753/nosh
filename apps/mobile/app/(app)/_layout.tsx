import { Redirect, router, Stack } from 'expo-router';
import React, { useEffect } from 'react';
import { useAuth } from '../../src/hooks/useAuth';
import { isPersonalMode } from '../../src/personal/mode';

export default function AppLayout() {
  // Personal mode never signs in or calls the backend (see app/personal/).
  if (isPersonalMode) return <Redirect href="/personal" />;
  return <SignedInAppLayout />;
}

function SignedInAppLayout() {
  const { status } = useAuth();

  useEffect(() => {
    if (status === 'signed-out') {
      router.replace('/(auth)/sign-in');
    }
  }, [status]);

  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Nosh' }} />
      <Stack.Screen name="history" options={{ title: 'History' }} />
      <Stack.Screen name="progress" options={{ title: 'Progress' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Screen name="schedule" options={{ title: 'Meal times' }} />
    </Stack>
  );
}
