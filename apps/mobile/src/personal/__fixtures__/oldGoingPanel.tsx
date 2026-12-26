/** The screen before the taste map version (D075), kept only so that a test can compare what the two record. */
/**
 * Today after Go (final for this lunch, D037): how to get the dish (D050), then
 * the after-meal check.  Event IDs and links are the ones the old ticket used.
 */

import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import DeliverySheet from '../components/DeliverySheet';
import { formatMinutes, formatPrice } from '../data';
import { eventIds, type DeliveryApp, type HandoffMode, type MealSession, type PickSnapshot } from '../events';
import { appleMapsDirectionsUrl, deliverySearchUrl, takeoutUrl } from '../links';
import { usePersonal } from '../PersonalProvider';
import { MAX_TEXT_SCALE, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';
import type { PilotData } from '../types';
import PillButton from '../home/PillButton';
import { Title } from '../home/TodaySheet';

interface Props {
  data: PilotData;
  go: PickSnapshot;
  session: MealSession;
  isToday: boolean;
  look: RegionKey;
  width: number;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}

export default function GoingPanel({ data, go, session, isToday, look, width, busy, run }: Props) {
  const { append } = usePersonal();
  const [showDelivery, setShowDelivery] = useState(false);
  const takeout = takeoutUrl(go.website);
  const { confirm } = session;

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
  const openConfirm = () => router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } });
  const small = [styles.line, { color: look.soft }];
  const when = `${isToday ? 'Lunch is on' : 'Set for tomorrow'}, ${formatMinutes(go.minute)}`;

  return (
    <View style={styles.box}>
      <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.when, { color: look.ink }]}>
        {when}
      </Txt>
      <Title name={go.dishName} country={data.dishes[go.dishId]?.country} look={look} width={width} />
      <Txt numberOfLines={2} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={small}>
        <Txt w="bold" style={{ color: look.ink }}>
          {go.restaurant}
        </Txt>
        {[go.address, formatPrice(go.price)].filter(Boolean).map((x) => ` · ${x}`).join('')}
      </Txt>

      {confirm ? (
        <>
          <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.line, { color: look.ink }]} testID="logged">
            {confirm.outcome === 'didnt_go'
              ? 'Logged: you didn’t go this time.'
              : `Logged: ${confirm.dishName} at ${confirm.restaurant}.${confirm.isNew ? ' New to you!' : ''}`}
          </Txt>
          {confirm.outcome !== 'didnt_go' && !session.enjoy && (
            <PillButton label="Did you enjoy it?" fill={look.bar} ink={look.onBar} onPress={openConfirm} testID="did-you-enjoy" />
          )}
          <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={small}>
            Your next pick appears after 3 PM.
          </Txt>
        </>
      ) : (
        <>
          <View style={styles.row}>
            <PillButton label="Dine in" fill={look.bar} ink={look.onBar} size={19} height={54} style={styles.tile} disabled={busy}
              hint="Opens directions in Apple Maps" testID="dine-in"
              onPress={() => handoff('dine_in', appleMapsDirectionsUrl(go.address))} />
            {takeout && (
              <PillButton label="Takeout" ink={look.ink} size={15.5} height={54} style={styles.tile} disabled={busy}
                hint="Opens the restaurant website" testID="takeout" onPress={() => handoff('takeout', takeout)} />
            )}
            <PillButton label="Delivery" ink={look.ink} size={15.5} height={54} style={styles.tile} disabled={busy}
              hint="Choose a delivery app" testID="delivery" onPress={() => setShowDelivery(true)} />
          </View>
          <PillButton label="Did you eat it?" ink={look.ink} size={16} height={48} onPress={openConfirm} testID="did-you-eat" />
          <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.note, { color: look.soft }]}>
            {takeout ? 'Go is final for this lunch.' : 'Go is final for this lunch. No website on file for takeout.'}
          </Txt>
        </>
      )}

      <DeliverySheet
        visible={showDelivery}
        restaurant={go.restaurant}
        busy={busy}
        onClose={() => setShowDelivery(false)}
        onPick={(app) => {
          setShowDelivery(false);
          handoff('delivery', deliverySearchUrl(app, go.restaurant), app);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  when: { fontSize: 15 },
  line: { fontSize: 15, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 8, marginTop: 2 },
  tile: { flex: 1, paddingHorizontal: 6 },
  note: { fontSize: 13, lineHeight: 17, textAlign: 'center' },
});
