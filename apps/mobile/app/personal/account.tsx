/** Food limits (`edit=food`) or the price limit (`edit=price`), changed from You.  Only with an account (D074). */

import { Redirect, router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { useAccount } from '../../src/personal/source';
import FoodLimits from '../../src/server/FoodLimits';
import PriceLimit from '../../src/server/PriceLimit';

export default function AccountScreen() {
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const settings = useAccount()?.settings;
  if (!settings?.foodLimits || settings.priceLimitCents === undefined) return <Redirect href="/personal" />;
  const back = () => router.back();
  return edit === 'price' ? (
    <PriceLimit
      value={settings.priceLimitCents}
      editing
      onBack={back}
      onDone={async (cents) => {
        await settings.savePrice(cents);
        back();
      }}
    />
  ) : (
    <FoodLimits
      value={settings.foodLimits}
      editing
      onBack={back}
      onDone={async (limits) => {
        await settings.saveFoodLimits(limits);
        back();
      }}
    />
  );
}
