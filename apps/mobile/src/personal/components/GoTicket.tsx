/**
 * The ticket after Go is recorded (final for the window, D037): the pick as it
 * was when Go was pressed, then "Dine in, takeout or delivery?" (D050) and the
 * after-meal check.  Event IDs and hand-off links are unchanged from the
 * earlier card; only the presentation is new.
 */

import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMinutes, formatPrice } from '../data';
import { eventIds, type DeliveryApp, type HandoffMode, type MealSession, type PickSnapshot } from '../events';
import { appleMapsDirectionsUrl, deliverySearchUrl, takeoutUrl } from '../links';
import { usePersonal } from '../PersonalProvider';
import { T } from '../theme';
import type { PilotData } from '../types';
import DeliverySheet from './DeliverySheet';
import { DishName, FieldGrid, TicketHeader, TicketPicture, ticketStyles } from './TicketParts';
import { TicketButton } from './TicketButton';

interface Props {
  data: PilotData;
  session: MealSession;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}

export default function GoTicket({ data, session, busy, run }: Props) {
  const { append } = usePersonal();
  const pick = session.go as PickSnapshot;
  const dish = data.dishes[pick.dishId];
  const [showDelivery, setShowDelivery] = useState(false);
  const takeout = takeoutUrl(pick.website);
  const confirm = session.confirm;

  const handoff = (mode: HandoffMode, url: string | null, app?: DeliveryApp) =>
    run(async () => {
      await append({
        id: eventIds.handoff(session.windowKey, mode, app),
        type: 'handoff',
        windowKey: session.windowKey,
        mode,
        ...(app ? { app } : {}),
      });
      if (url) await Linking.openURL(url);
    });

  const openConfirm = () =>
    router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } });

  return (
    <View style={[ticketStyles.body, ticketStyles.bodyRounded, styles.shadow]}>
      <TicketHeader left="LUNCH IS SET" right={pick.isNew ? 'NEW TO YOU' : 'FAMILIAR'} />
      <TicketPicture dishId={pick.dishId} name={pick.dishName} country={dish?.country ?? ''} role={dish?.role} />
      <DishName name={pick.dishName} />
      <FieldGrid
        fields={[
          { label: 'RESTAURANT', value: pick.restaurant },
          { label: 'LUNCH AT', value: formatMinutes(pick.minute) },
          { label: 'ADDRESS', value: pick.address },
          { label: 'PRICE AS LISTED', value: formatPrice(pick.price) ?? '—' },
        ]}
      />

      {confirm ? (
        <View style={styles.block}>
          <Text style={ticketStyles.text}>
            {confirm.outcome === 'didnt_go'
              ? "Logged: you didn't go this time."
              : `Logged: ${confirm.dishName} at ${confirm.restaurant}.`}
          </Text>
          {confirm.isNew && <Text style={styles.newMoment}>New to you! 🎉</Text>}
          {confirm.outcome !== 'didnt_go' && !session.enjoy && (
            <TicketButton label="Did you enjoy it?" kind="outline" onPress={openConfirm} />
          )}
          <Text style={ticketStyles.text}>Your next pick appears after 3 PM.</Text>
        </View>
      ) : (
        <View style={styles.block}>
          <Text style={styles.small} numberOfLines={2}>
            Go is final for this lunch. Nosh asks afterwards what you actually ate.
          </Text>
          <Text style={styles.q}>Dine in, takeout or delivery?</Text>
          <View style={styles.row}>
            <TicketButton
              label="Dine in"
              kind="dark"
              style={styles.flex}
              onPress={() => handoff('dine_in', appleMapsDirectionsUrl(pick.address))}
              disabled={busy}
              hint="Opens directions in Apple Maps"
              testID="dine-in"
            />
            <TicketButton
              label="Takeout"
              kind="outline"
              style={styles.flex}
              onPress={() => handoff('takeout', takeout)}
              disabled={busy || !takeout}
              hint={takeout ? 'Opens the restaurant website' : 'No website on file'}
              testID="takeout"
            />
            <TicketButton
              label="Delivery"
              kind="outline"
              style={styles.flex}
              onPress={() => setShowDelivery(true)}
              disabled={busy}
              hint="Choose a delivery app"
              testID="delivery"
            />
          </View>
          {!takeout && <Text style={styles.small}>No website on file for takeout.</Text>}
          <TicketButton label="Did you eat it?" kind="primary" onPress={openConfirm} testID="did-you-eat" />
        </View>
      )}

      <DeliverySheet
        visible={showDelivery}
        restaurant={pick.restaurant}
        busy={busy}
        onClose={() => setShowDelivery(false)}
        onPick={(app) => {
          setShowDelivery(false);
          handoff('delivery', deliverySearchUrl(app, pick.restaurant), app);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 13,
    shadowOffset: { width: 0, height: 14 },
  },
  block: { gap: 8, flexShrink: 0 },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  small: { fontSize: 12, lineHeight: 16, color: T.key },
  q: { fontSize: 16, fontWeight: '700', color: T.ink },
  newMoment: { fontSize: 18, fontWeight: '800', color: T.red },
});
