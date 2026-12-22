/**
 * Hidden route for the map risk test (taste map milestone 0).  The map and its
 * drawing library load only when this screen opens, so they cost the rest of the
 * app nothing.
 */

import { Redirect, Stack } from 'expo-router';
import React, { lazy, Suspense } from 'react';
import { mapTestEnabled } from '../../src/personal/mapTest/enabled';

const MapTestScreen = lazy(() => import('../../src/personal/mapTest/MapTestScreen'));

export default function MapTestRoute() {
  if (!mapTestEnabled) return <Redirect href="/personal" />;
  return (
    <>
      {/* The map uses sideways swipes itself, so the swipe back is off. */}
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <Suspense fallback={null}>
        <MapTestScreen />
      </Suspense>
    </>
  );
}
