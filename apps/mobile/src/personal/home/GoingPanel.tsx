/**
 * On your way: Today from the slide on.  For five seconds it can be undone; then
 * Go is saved and final for this lunch (D037), and the ways to get the dish open
 * (D050).  Event IDs and links are the ones the old ticket used.
 */

import * as Linking from 'expo-linking';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import DeliverySheet from '../components/DeliverySheet';
import { formatMinutes, formatPrice } from '../data';
import { answerableFrom, eventIds, type DeliveryApp, type HandoffMode, type MealSession, type PickSnapshot } from '../events';
import { appleMapsDirectionsUrl, deliverySearchUrl, FIRST_CITY, takeoutUrl } from '../links';
import { usePersonal } from '../PersonalProvider';
import { INK, MAX_TEXT_SCALE, ORANGE, SHEET, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';
import PillButton from './PillButton';
import { Title } from './TodaySheet';

type Plan = Pick<PickSnapshot, 'dishName' | 'restaurant' | 'address' | 'city' | 'website' | 'price' | 'minute'>;

interface Props {
  plan: Plan;
  session: MealSession;
  isToday: boolean;
  look: RegionKey;
  width: number;
  busy: boolean;
  /** While the slide can be taken back.  Nothing is saved yet, so nothing else can be tapped. */
  undo?: { left: number; saving: boolean; onUndo: () => void };
  /** When the next pick comes. */
  nextLine: string;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  /** Opens the after-lunch questions. */
  onBack: () => void;
}

const UNDO_WIDTH = 104;

export default function GoingPanel({ plan, session, isToday, look, width, busy, undo, nextLine, run, onBack }: Props) {
  const { append, now } = usePersonal();
  const [showDelivery, setShowDelivery] = useState(false);
  const city = plan.city ?? FIRST_CITY;
  const takeout = takeoutUrl(plan.website);
  const { confirm } = session;
  const chosen = session.handoffs[session.handoffs.length - 1]?.mode;
  // Not before the lunch itself: an answer is final.
  const askable = now >= answerableFrom(session.windowKey, plan.minute);
  const off = busy || undo !== undefined;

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
  const tellWhen = askable
    ? 'After lunch, tell Nosh how it went.'
    : isToday
      ? `From ${formatMinutes(plan.minute)}, tell Nosh how it went.`
      : 'Tomorrow, after lunch, tell Nosh how it went.';
  const small = [styles.line, { color: look.soft }];
  const strong = { color: look.ink };
  const title = confirm ? 'Lunch logged' : isToday ? 'On your way' : 'Set for tomorrow';

  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <View style={styles.title}>
          <Title name={title} look={look} width={undo ? width - UNDO_WIDTH - 10 : width} />
        </View>
        {undo?.saving && (
          <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.undo, styles.saving, strong]}>
            Saving…
          </Txt>
        )}
        {undo && !undo.saving && (
          <PillButton label={`Undo · ${undo.left}s`} ink={look.ink} height={46} size={15.5} style={styles.undo} onPress={undo.onUndo} testID="undo-go" />
        )}
      </View>
      {confirm ? (
        <>
          <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.line, strong]} testID="logged">
            {confirm.outcome === 'didnt_go'
              ? 'Logged: you didn’t go this time.'
              : `Logged: ${confirm.dishName} at ${confirm.restaurant}.${confirm.isNew ? ' New to you!' : ''}`}
          </Txt>
          {confirm.outcome !== 'didnt_go' && !session.enjoy && askable && (
            <PillButton label="Did you enjoy it?" fill={look.bar} ink={look.onBar} onPress={onBack} testID="did-you-enjoy" />
          )}
          <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={small}>
            {nextLine}
          </Txt>
        </>
      ) : (
        <>
          <Txt numberOfLines={3} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={small}>
            <Txt w="bold" style={strong}>{plan.dishName}</Txt>
            {' at '}
            <Txt w="bold" style={strong}>{plan.restaurant}</Txt>
            {[formatMinutes(plan.minute), plan.address, formatPrice(plan.price)].filter(Boolean).map((x) => ` · ${x}`).join('')}
          </Txt>
          <View style={styles.row}>
            <Way name="Dine in" how="Apple Maps" on={chosen === 'dine_in'} look={look} disabled={off} testID="dine-in"
              onPress={() => handoff('dine_in', appleMapsDirectionsUrl(plan.address, city))} />
            {takeout && (
              <Way name="Takeout" how="Their website" on={chosen === 'takeout'} look={look} disabled={off} testID="takeout"
                onPress={() => handoff('takeout', takeout)} />
            )}
            <Way name="Delivery" how="Pick an app" on={chosen === 'delivery'} look={look} disabled={off} testID="delivery"
              onPress={() => setShowDelivery(true)} />
          </View>
          <View style={styles.after}>
            <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.note, { color: look.soft }]} testID="tell-when">
              {undo
                ? 'These open once Undo runs out.'
                : `${tellWhen}${takeout ? '' : ' No website on file for takeout.'}`}
            </Txt>
            {askable && (
              <PillButton label="I’m back" fill={look.bar} ink={look.onBar} height={48} size={18} disabled={off} onPress={onBack}
                hint="Asks what you ate" testID="did-you-eat" />
            )}
          </View>
        </>
      )}

      <DeliverySheet
        visible={showDelivery}
        restaurant={plan.restaurant}
        city={city}
        busy={busy}
        onClose={() => setShowDelivery(false)}
        onPick={(app) => {
          setShowDelivery(false);
          handoff('delivery', deliverySearchUrl(app, plan.restaurant, city), app);
        }}
      />
    </View>
  );
}

interface WayProps {
  name: string;
  how: string;
  on: boolean;
  look: RegionKey;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}

/** One way to get the dish.  The chosen one is orange, with its small words on cream. */
function Way({ name, how, on, look, disabled, onPress, testID }: WayProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${how}`}
      accessibilityState={{ disabled, selected: on }}
      testID={testID}
      style={({ pressed }) => [
        styles.way,
        { backgroundColor: on ? ORANGE : look.bar, borderColor: on ? ORANGE : look.bar },
        (pressed || disabled) && styles.dim,
      ]}
    >
      <Txt w="display" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={[styles.wayName, { color: on ? '#ffffff' : look.onBar }]}>
        {name}
      </Txt>
      <View style={[styles.wayFoot, on && styles.wayFootOn]}>
        <Txt w="semibold" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={[styles.how, { color: on ? INK : look.onBar }]}>
          {how}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1 },
  undo: { width: UNDO_WIDTH, paddingHorizontal: 6 },
  saving: { fontSize: 15.5, textAlign: 'center' },
  line: { fontSize: 15, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 8, marginTop: 4 },
  way: { flex: 1, height: 68, borderRadius: 20, borderWidth: 3, overflow: 'hidden', justifyContent: 'space-between' },
  dim: { opacity: 0.55 },
  wayName: { fontSize: 20, lineHeight: 24, letterSpacing: -0.3, paddingHorizontal: 9, paddingTop: 6 },
  wayFoot: { height: 27, justifyContent: 'center', paddingHorizontal: 9 },
  wayFootOn: { backgroundColor: SHEET },
  how: { fontSize: 13 },
  after: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  note: { flex: 1, fontSize: 14.5, lineHeight: 19 },
});
