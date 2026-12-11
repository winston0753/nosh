/**
 * Today: one dish at one restaurant for the current (or next) lunch.
 *
 * Go / Another / Not today follow the lunch-pick prototype.  Go is final for
 * the meal window (D037): afterwards the card stays on that pick, asks
 * "Dine in, takeout or delivery?" (D050), and offers the after-meal check.
 */

import * as Linking from 'expo-linking';
import { Redirect, router } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Alert, SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import DishVisual from '../../src/personal/components/DishVisual';
import { Button, Tag } from '../../src/personal/components/Ui';
import { formatMinutes, formatPrice } from '../../src/personal/data';
import {
  eventIds,
  pendingConfirmations,
  sessionFor,
  tasteInputs,
  type DeliveryApp,
  type HandoffMode,
  type MealSession,
  type PickSnapshot,
} from '../../src/personal/events';
import {
  appleMapsDirectionsUrl,
  DELIVERY_APPS,
  deliverySearchUrl,
  takeoutUrl,
} from '../../src/personal/links';
import { lunchSlots } from '../../src/personal/mealWindow';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { rankLunch, type Candidate } from '../../src/personal/rank';
import { C } from '../../src/personal/theme';
import type { PilotData } from '../../src/personal/types';

function dayLabel(windowKey: string): string {
  const [date] = windowKey.split('#');
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export default function TodayScreen() {
  const { data, settings, events, lunch, append } = usePersonal();
  // Fix the lunch time once per window so the pick does not drift with the clock.
  const [chosen, setChosen] = useState({ key: lunch.key, minute: lunch.defaultMinute });
  if (chosen.key !== lunch.key) setChosen({ key: lunch.key, minute: lunch.defaultMinute });
  const minute = chosen.key === lunch.key ? chosen.minute : lunch.defaultMinute;
  const [busy, setBusy] = useState(false);

  const session = useMemo(() => sessionFor(events, lunch.key), [events, lunch.key]);
  const taste = useMemo(() => tasteInputs(settings.seeds, events), [settings.seeds, events]);
  const ranked = useMemo(
    () =>
      data.ok
        ? rankLunch(data.data, {
            day: lunch.day,
            minute,
            liked: taste.liked,
            tried: taste.tried,
            skip: session.skip,
            penalties: session.penalties,
          })
        : null,
    [data, lunch.day, minute, taste, session.skip, session.penalties],
  );
  const pending = useMemo(() => pendingConfirmations(events, lunch.key)[0] ?? null, [events, lunch.key]);

  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      if (busy) return;
      setBusy(true);
      try {
        await fn();
      } catch {
        Alert.alert('Could not save', 'Nothing was lost. Please try again.');
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  if (!data.ok || !ranked) return null;
  if (!settings.onboarded) return <Redirect href="/personal/onboarding" />;

  const wk = lunch.key;
  const top = ranked.candidates[0];

  const respond = (action: 'another' | 'not_today' | 'undo_not_today' | 'reset_passes') =>
    run(() =>
      append({
        id:
          action === 'another' && top
            ? eventIds.another(wk, session.toggleSeq, top.dishId, top.restaurant.name)
            : eventIds.toggle(wk, action, session.toggleSeq),
        type: 'response',
        windowKey: wk,
        action,
        dishId: action === 'another' && top ? top.dishId : null,
        restaurant: action === 'another' && top ? top.restaurant.name : null,
      }),
    );

  const go = (c: Candidate) =>
    run(() =>
      append({
        id: eventIds.go(wk),
        type: 'response',
        windowKey: wk,
        action: 'go',
        dishId: c.dishId,
        restaurant: c.restaurant.name,
        pick: {
          dishId: c.dishId,
          dishName: c.dish.name,
          restaurant: c.restaurant.name,
          address: c.restaurant.address,
          website: c.restaurant.website,
          price: c.offer.price,
          why: c.why,
          isNew: c.isNew,
          minute,
        },
      }),
    );

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.brand}>Nosh</Text>
          <Text style={styles.h1}>
            {lunch.isToday ? 'Lunch today' : 'Lunch tomorrow'} in San Mateo
          </Text>
          <Text style={styles.sub}>
            {ranked.openCount} of {ranked.restaurantCount} restaurants open at {formatMinutes(minute)}
            {' · '}
            {ranked.dishCount} lunch dishes
          </Text>
          {session.state !== 'go' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slots}>
              {lunchSlots().map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setChosen({ key: wk, minute: m })}
                  style={[styles.slot, m === minute && styles.slotOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: m === minute }}
                >
                  <Text style={[styles.slotText, m === minute && styles.slotTextOn]}>{formatMinutes(m)}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {pending && <PendingBanner session={pending} />}

        {session.state === 'go' && session.go ? (
          <GoCard data={data.data} session={session} busy={busy} run={run} />
        ) : session.state === 'skipped' ? (
          <View style={styles.card}>
            <View style={styles.tags}>
              <Tag label="Not today" />
            </View>
            <Text style={styles.dish}>Lunch skipped</Text>
            <Text style={styles.state}>Nosh won’t suggest anything else for this lunch. Nothing is held against these dishes.</Text>
            <Button label="Undo" kind="primary" onPress={() => respond('undo_not_today')} disabled={busy} />
          </View>
        ) : !top ? (
          <View style={styles.card}>
            <View style={styles.tags}>
              <Tag label="No pick" />
            </View>
            <Text style={styles.dish}>Nothing open</Text>
            <Text style={styles.state}>
              No restaurant here is open for lunch at {formatMinutes(minute)} on this day, or you’ve passed on every
              dish. Try another time.
            </Text>
            {session.skip.length > 0 && (
              <Button label="Show passed dishes again" kind="primary" onPress={() => respond('reset_passes')} disabled={busy} />
            )}
          </View>
        ) : (
          <PickCard c={top} busy={busy} onGo={() => go(top)} onAnother={() => respond('another')} onNotToday={() => respond('not_today')} />
        )}

        <View style={styles.nav}>
          <TouchableOpacity onPress={() => router.push('/personal/history')} accessibilityRole="button">
            <Text style={styles.navLink}>Journal</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/personal/settings')} accessibilityRole="button">
            <Text style={styles.navLink}>Settings</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.foot}>
          Menus come from each restaurant’s own website; dish matches are generated and not yet reviewed, so check the
          menu before you go. Everything you do here stays on this phone.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function PickCard(props: {
  c: Candidate;
  busy: boolean;
  onGo: () => void;
  onAnother: () => void;
  onNotToday: () => void;
}) {
  const { c, busy } = props;
  const names = c.offer.names.filter((n) => n.toLowerCase() !== c.dish.name.toLowerCase());
  const asWritten = (names.length ? names : c.offer.names).map((n) => `“${n}”`).join(' or ');
  const price = formatPrice(c.offer.price);
  return (
    <View style={styles.card}>
      <DishVisual dishId={c.dishId} name={c.dish.name} country={c.dish.country} role={c.dish.role} />
      <View style={styles.tags}>
        <Tag label={c.isNew ? 'New to you' : 'Familiar'} highlight={c.isNew} />
        <Tag label={c.dish.country} />
      </View>
      <Text style={styles.dish}>{c.dish.name}</Text>
      <Text style={styles.at}>at {c.restaurant.name}</Text>
      <Text style={styles.addr}>
        {c.restaurant.address} · open until {formatMinutes(c.openUntil)}
      </Text>
      {!!c.dish.desc && <Text style={styles.desc}>{c.dish.desc}</Text>}
      <View style={styles.facts}>
        <Text style={styles.fact}>
          <Text style={styles.b}>Why this: </Text>
          {c.why}
        </Text>
        <Text style={styles.fact}>
          <Text style={styles.b}>On the menu as </Text>
          {asWritten}
          {price ? ` · ${price}` : ''}
        </Text>
      </View>
      <Button label="Go" kind="primary" onPress={props.onGo} disabled={busy} testID="go" />
      <View style={styles.row}>
        <Button label="Another" onPress={props.onAnother} disabled={busy} style={styles.flex} testID="another" />
        <Button label="Not today" onPress={props.onNotToday} disabled={busy} style={styles.flex} testID="not-today" />
      </View>
    </View>
  );
}

function GoCard(props: {
  data: PilotData;
  session: MealSession;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { append } = usePersonal();
  const { session, data, busy, run } = props;
  const pick = session.go as PickSnapshot;
  const dish = data.dishes[pick.dishId];
  const [showDelivery, setShowDelivery] = useState(false);
  const price = formatPrice(pick.price);
  const takeout = takeoutUrl(pick.website);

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

  const confirm = session.confirm;

  return (
    <View style={styles.card}>
      <DishVisual dishId={pick.dishId} name={pick.dishName} country={dish?.country ?? ''} role={dish?.role} />
      <View style={styles.tags}>
        <Tag label="Lunch is set" highlight />
        {pick.isNew && <Tag label="New to you" />}
      </View>
      <Text style={styles.dish}>{pick.dishName}</Text>
      <Text style={styles.at}>at {pick.restaurant}</Text>
      <Text style={styles.addr}>
        {pick.address}
        {price ? ` · ${price}` : ''}
      </Text>

      {confirm ? (
        <View style={styles.facts}>
          <Text style={styles.fact}>
            {confirm.outcome === 'didnt_go'
              ? "Logged: you didn't go this time."
              : `Logged: ${confirm.dishName} at ${confirm.restaurant}.`}
          </Text>
          {confirm.isNew && <Text style={styles.newMoment}>New to you! 🎉</Text>}
          {confirm.outcome !== 'didnt_go' && !session.enjoy && (
            <Button
              label="Did you enjoy it?"
              onPress={() => router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } })}
            />
          )}
          <Text style={styles.state}>Your next pick appears after 3 PM.</Text>
        </View>
      ) : (
        <>
          <Text style={styles.state}>Go is final for this lunch. Nosh asks afterwards what you actually ate.</Text>
          <Text style={styles.q}>Dine in, takeout or delivery?</Text>
          <Button
            label="Dine in · directions"
            onPress={() => handoff('dine_in', appleMapsDirectionsUrl(pick.address))}
            disabled={busy}
            testID="dine-in"
          />
          <Button
            label={takeout ? 'Takeout · restaurant website' : 'Takeout · no website on file'}
            onPress={() => handoff('takeout', takeout)}
            disabled={busy || !takeout}
            testID="takeout"
          />
          <Button label="Delivery" onPress={() => setShowDelivery((v) => !v)} disabled={busy} testID="delivery" />
          {showDelivery && (
            <View style={styles.delivery}>
              <Text style={styles.hint}>
                Opens a search for “{pick.restaurant} San Mateo” in the app. Direct restaurant links come later.
              </Text>
              {DELIVERY_APPS.map(({ app, label }) => (
                <Button
                  key={app}
                  label={`Search ${label}`}
                  onPress={() => handoff('delivery', deliverySearchUrl(app, pick.restaurant), app)}
                  disabled={busy}
                />
              ))}
            </View>
          )}
          <Button
            label="Did you eat it?"
            kind="primary"
            onPress={() => router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } })}
            testID="did-you-eat"
          />
        </>
      )}
    </View>
  );
}

function PendingBanner({ session }: { session: MealSession }) {
  const pick = session.go as PickSnapshot;
  return (
    <TouchableOpacity
      style={styles.banner}
      onPress={() => router.push({ pathname: '/personal/confirm', params: { windowKey: session.windowKey } })}
      accessibilityRole="button"
    >
      <Text style={styles.bannerTitle}>Lunch on {dayLabel(session.windowKey)}</Text>
      <Text style={styles.bannerBody}>
        Did you eat {pick.dishName} at {pick.restaurant}? Tap to tell Nosh.
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingBottom: 32 },
  header: { backgroundColor: C.red, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16, gap: 4 },
  brand: { color: '#fff', fontWeight: '800', fontSize: 14, opacity: 0.85 },
  h1: { color: '#fff', fontWeight: '800', fontSize: 26 },
  sub: { color: '#fff', fontSize: 13, opacity: 0.9 },
  slots: { gap: 8, paddingTop: 10 },
  slot: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  slotOn: { backgroundColor: '#fff' },
  slotText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  slotTextOn: { color: C.red },
  card: { padding: 20, gap: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dish: { fontSize: 34, fontWeight: '800', color: C.ink, letterSpacing: -0.5 },
  at: { fontSize: 17, fontWeight: '600', color: C.ink },
  addr: { fontSize: 14, color: C.muted },
  desc: { fontSize: 15, color: C.muted },
  facts: { backgroundColor: C.soft, borderRadius: 14, padding: 14, gap: 8 },
  fact: { fontSize: 14, color: C.ink },
  b: { fontWeight: '600' },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  state: { fontSize: 15, color: C.muted },
  q: { fontSize: 18, fontWeight: '700', color: C.ink, marginTop: 6 },
  delivery: { gap: 8, paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: C.line },
  hint: { fontSize: 13, color: C.muted },
  newMoment: { fontSize: 20, fontWeight: '800', color: C.red },
  banner: { margin: 16, marginBottom: 0, padding: 14, borderRadius: 14, backgroundColor: C.sun },
  bannerTitle: { fontWeight: '700', color: C.sunInk },
  bannerBody: { color: C.sunInk },
  nav: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 16 },
  navLink: { fontSize: 16, color: C.red, fontWeight: '600', padding: 8 },
  foot: { fontSize: 12, color: C.muted, paddingHorizontal: 20, paddingTop: 12 },
});
