/**
 * The after-lunch questions are a layer of the home screen (D067).  This address
 * stays for the old ticket and for links: it opens home with the questions up.
 */

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

export default function ConfirmRoute() {
  const { windowKey } = useLocalSearchParams<{ windowKey?: string }>();
  useEffect(() => {
    router.dismissTo({ pathname: '/personal', params: windowKey ? { ask: windowKey } : {} });
  }, [windowKey]);
  return null;
}
