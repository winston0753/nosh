/**
 * The map risk test (taste map milestone 0): a throwaway screen that shows
 * whether a Skia map moves smoothly on the phone.  How to run and judge it is in
 * docs/tastemap/m0-checklist.md.  It reads the pilot data and saves nothing.
 */

import { Canvas } from '@shopify/react-native-skia';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { cancelAnimation, Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { dishImage } from '../dishImages';
import { usePersonal } from '../PersonalProvider';
import { cameraAt, screenToMap, settleTab, type MapPoint } from './camera';
import { MapScene } from './MapScene';
import { buildTestMap, dayAt, townAt, type TestMap } from './testMap';
import { perSecond, type Timing } from './timing';
import { useFrameStats } from './useFrameStats';

const TABS = ['Flavor country', 'Today', 'You'] as const;
const GLIDE = { duration: 650, easing: Easing.bezier(0.5, 0, 0.15, 1) };
const RELEASE = { duration: 380, easing: Easing.out(Easing.cubic) };
const hasPicture = (id: number) => dishImage(id) !== undefined;

const NO_COUNTS = { moves: 0, swipes: 0, floods: 0 };

export default function MapTestScreen() {
  const { data } = usePersonal();
  const map = useMemo(() => (data.ok ? buildTestMap(data.data.dishes, hasPicture) : null), [data]);
  // PersonalLayout already explains missing data, so there is nothing to say here.
  return map ? <MapTest map={map} /> : null;
}

function MapTest({ map }: { map: TestMap }) {
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const screen = useMemo(() => ({ w, h }), [w, h]);

  const [dayNumber, setDayNumber] = useState(0);
  const day = useMemo(() => dayAt(map, dayNumber, hasPicture), [map, dayNumber]);
  const before = useMemo(() => (dayNumber > 0 ? dayAt(map, dayNumber - 1, hasPicture) : null), [map, dayNumber]);
  const [tabNow, setTabNow] = useState(0);
  const [pickNow, setPickNow] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [tapped, setTapped] = useState<readonly string[]>([]);
  const [counts, setCounts] = useState(NO_COUNTS);

  const tab = useSharedValue(0);
  const hop = useSharedValue(0);
  const from = useSharedValue(0);
  const to = useSharedValue(1);
  const pickPoints = useSharedValue<MapPoint[]>([]);
  const picks = useMemo(() => day.picks.flatMap((id) => day.towns.filter((t) => t.id === id)), [day]);
  useEffect(() => {
    pickPoints.set(picks.map(({ x, y }) => ({ x, y })));
  }, [picks, pickPoints]);

  const camera = useDerivedValue(() => {
    const points = pickPoints.get();
    const middle = { x: 560, y: 800 };
    return cameraAt(screen, tab.get(), hop.get(), points[from.get()] ?? middle, points[to.get()] ?? middle);
  });
  const motion = useMemo(() => ({ camera, tab, hop, from, to }), [camera, tab, hop, from, to]);
  const { stats, reset: resetStats } = useFrameStats(tab, hop);

  const arriveAtTab = useCallback(
    (next: number, swiped: boolean) => {
      setTabNow(next);
      setSelected(null);
      if (next === tabNow) return;
      setCounts((c) => ({
        moves: c.moves + 1,
        swipes: c.swipes + (swiped ? 1 : 0),
        floods: c.floods + (next === 1 ? 1 : 0),
      }));
    },
    [tabNow],
  );
  const arriveAtPick = useCallback((next: number) => {
    setPickNow(next);
    setCounts((c) => ({ ...c, moves: c.moves + 1 }));
  }, []);

  const goTo = (next: number) => {
    tab.set(withTiming(next, GLIDE));
    arriveAtTab(next, false);
  };

  const nextDay = () => {
    from.set(0);
    to.set(1);
    hop.set(0);
    setPickNow(0);
    setSelected(null);
    setTapped([]);
    setDayNumber((n) => n + 1);
  };

  const onTap = useCallback(
    (x: number, y: number) => {
      const town = townAt(day.towns, x, y);
      setSelected(town?.id ?? null);
      if (town) setTapped((ids) => (ids.includes(town.id) ? ids : [...ids, town.id]));
    },
    [day],
  );

  const axis = useSharedValue<'none' | 'undecided' | 'sideways' | 'up'>('none');
  const dragStart = useSharedValue(0);
  const dragOffset = useSharedValue(0);

  const pan = Gesture.Pan()
    .minDistance(8)
    .maxPointers(1)
    .onStart(() => {
      axis.set('undecided');
    })
    .onUpdate((e) => {
      // Pick the direction from the first real movement: some platforms start a drag at 0, 0.
      if (axis.get() === 'undecided' && Math.hypot(e.translationX, e.translationY) >= 4) {
        if (Math.abs(e.translationX) >= Math.abs(e.translationY)) {
          cancelAnimation(tab);
          axis.set('sideways');
          dragStart.set(tab.get());
          dragOffset.set(e.translationX);
        } else if (Math.abs(tab.get() - 1) < 0.02) {
          cancelAnimation(hop);
          axis.set('up');
          dragStart.set(hop.get());
          dragOffset.set(e.translationY);
        } else {
          axis.set('none');
        }
      }
      if (axis.get() === 'sideways') {
        const next = dragStart.get() - (e.translationX - dragOffset.get()) / screen.w;
        // Past either end the map gives a little, then stops.
        tab.set(Math.min(2.08, Math.max(-0.08, next)));
      } else if (axis.get() === 'up') {
        const next = dragStart.get() - (e.translationY - dragOffset.get()) / (screen.h * 0.6);
        hop.set(Math.min(1, Math.max(0, next)));
      }
    })
    .onEnd((e) => {
      if (axis.get() === 'sideways') {
        const next = settleTab(tab.get(), dragStart.get(), -e.velocityX / screen.w);
        tab.set(withTiming(next, RELEASE));
        scheduleOnRN(arriveAtTab, next, true);
      } else if (axis.get() === 'up') {
        if (hop.get() - (e.velocityY / screen.h) * 0.2 > 0.2) {
          hop.set(
            withTiming(1, GLIDE, (finished) => {
              if (!finished) return;
              const next = to.get();
              from.set(next);
              to.set((next + 1) % 3);
              hop.set(0);
              scheduleOnRN(arriveAtPick, next);
            }),
          );
        } else {
          hop.set(withTiming(0, RELEASE));
        }
      }
      axis.set('none');
    });

  const tap = Gesture.Tap()
    .maxDistance(10)
    .onEnd((e, success) => {
      if (!success || Math.abs(tab.get() - 1) < 0.5) return;
      const p = screenToMap(screen, camera.get(), e.x, e.y);
      scheduleOnRN(onTap, p.x, p.y);
    });

  const selectedTown = day.towns.find((t) => t.id === selected);
  const tried = day.towns.filter((t) => t.tried).length;
  const hero = picks[pickNow];
  const title =
    tabNow === 1
      ? (hero?.name ?? '')
      : (selectedTown?.name ?? (tabNow === 0 ? `${tried} of these ${day.towns.length} are yours` : 'You'));
  const hint =
    tabNow === 1
      ? `Swipe up for ${picks[(pickNow + 1) % 3]?.name ?? 'the next town'}`
      : `${tapped.length} of ${day.towns.length} towns tapped · day ${dayNumber + 1} · ${map.total} dishes loaded`;

  return (
    <GestureHandlerRootView style={styles.fill}>
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <View style={styles.fill} testID="map-test">
          <Canvas style={styles.fill} opaque>
            <MapScene
              screen={screen}
              motion={motion}
              day={day}
              before={before}
              regionCounts={map.regionCounts}
              selected={selected}
            />
          </Canvas>
        </View>
      </GestureDetector>

      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.tabs}>
          {TABS.map((name, i) => (
            <Pressable
              key={name}
              onPress={() => goTo(i)}
              style={[styles.tab, i === tabNow && styles.tabOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: i === tabNow }}
            >
              <Text style={[styles.tabText, i === tabNow && styles.tabTextOn]}>{name}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={[styles.panel, { paddingBottom: insets.bottom + 10 }]}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.hint} numberOfLines={1}>
          {hint}
        </Text>
        <Text style={styles.numbers} testID="map-test-numbers">
          {`Last glide  ${line(stats.lastUi, stats.lastJs)}\n`}
          {`Since reset ${line(stats.allUi, stats.allJs)}\n`}
          {`Slow frames ${stats.allUi.slow} of ${stats.allUi.frames} · longest ${Math.round(stats.allUi.worst)} ms\n`}
          {`Moves ${counts.moves} · tab swipes ${counts.swipes} · floods ${counts.floods}`}
        </Text>
        <View style={styles.row}>
          <Small label="Next day" onPress={nextDay} disabled={tabNow !== 0} />
          <Small
            label="Reset numbers"
            onPress={() => {
              resetStats();
              setCounts(NO_COUNTS);
              setTapped([]);
            }}
          />
          <Small label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/personal'))} />
        </View>
      </View>
    </GestureHandlerRootView>
  );
}

function line(ui: Timing, js: Timing): string {
  return ui.frames === 0 ? '–' : `UI ${perSecond(ui)} fps · JS ${perSecond(js)} fps`;
}

function Small({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[styles.small, disabled && styles.smallOff]}
    >
      <Text style={styles.smallText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  tabs: { flexDirection: 'row', backgroundColor: '#fbf6ec', borderRadius: 26, padding: 4 },
  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22 },
  tabOn: { backgroundColor: '#2a1f17' },
  tabText: { fontSize: 16, fontWeight: '700', color: '#2a1f17' },
  tabTextOn: { color: '#fbf6ec' },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#fffaf2',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 4,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#2a1f17' },
  hint: { fontSize: 13, color: '#6b5a4b' },
  numbers: { fontSize: 12, lineHeight: 17, color: '#2a1f17', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 8, marginTop: 4 },
  small: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#6b5a4b',
  },
  smallOff: { opacity: 0.35 },
  smallText: { fontSize: 14, fontWeight: '700', color: '#2a1f17' },
});
