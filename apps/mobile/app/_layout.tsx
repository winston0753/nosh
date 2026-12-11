import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import React from 'react';
import { AuthProvider } from '../src/auth/AuthProvider';
import { isPersonalMode } from '../src/personal/mode';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 2, staleTime: 30_000 },
    mutations: { retry: 1 },
  },
});

export default function RootLayout() {
  // Personal mode (EXPO_PUBLIC_NOSH_MODE=personal) has no sign-in and no
  // backend: the (app) group redirects to /personal, which keeps everything
  // on the phone.  The default mode is unchanged.
  if (isPersonalMode) {
    return <Stack screenOptions={{ headerShown: false }} />;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
