/** Delivery app choices after Go (D050): each opens that app's search for the restaurant. */

import React from 'react';
import { StyleSheet, Text } from 'react-native';
import type { DeliveryApp } from '../events';
import { DELIVERY_APPS } from '../links';
import { T } from '../theme';
import Sheet from './Sheet';
import { TicketButton } from './TicketButton';

interface Props {
  visible: boolean;
  restaurant: string;
  busy: boolean;
  onClose: () => void;
  onPick: (app: DeliveryApp) => void;
}

export default function DeliverySheet({ visible, restaurant, busy, onClose, onPick }: Props) {
  return (
    <Sheet visible={visible} title="Delivery" onClose={onClose}>
      <Text style={styles.hint}>
        Opens a search for “{restaurant} San Mateo” in the app. Direct restaurant links come later.
      </Text>
      {DELIVERY_APPS.map(({ app, label }) => (
        <TicketButton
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
  hint: { fontSize: 13, lineHeight: 18, color: T.body },
});
