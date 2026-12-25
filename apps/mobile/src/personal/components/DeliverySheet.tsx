/** Delivery app choices after Go (D050): each opens that app's search for the restaurant. */

import React from 'react';
import { StyleSheet } from 'react-native';
import type { DeliveryApp } from '../events';
import { DELIVERY_APPS, FIRST_CITY } from '../links';
import { SOFT } from '../taste/theme';
import Txt from '../taste/Txt';
import Sheet from './Sheet';
import { Button } from './Ui';

interface Props {
  visible: boolean;
  restaurant: string;
  city?: string;
  busy: boolean;
  onClose: () => void;
  onPick: (app: DeliveryApp) => void;
}

export default function DeliverySheet({ visible, restaurant, city = FIRST_CITY, busy, onClose, onPick }: Props) {
  return (
    <Sheet visible={visible} title="Delivery" onClose={onClose}>
      <Txt style={styles.hint}>
        Opens a search for “{restaurant} {city}” in the app. Direct restaurant links come later.
      </Txt>
      {DELIVERY_APPS.map(({ app, label }) => (
        <Button
          key={app}
          label={`Search ${label}`}
          onPress={() => onPick(app)}
          disabled={busy}
          testID={`delivery-${app}`}
        />
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 13, lineHeight: 18, color: SOFT },
});
