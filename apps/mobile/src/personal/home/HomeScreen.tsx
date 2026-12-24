/**
 * The personal app's home: Map, Today and You are three stops of one camera over
 * one map (taste map design, D065).
 *
 * Back to front: the pick's plain region color, the Skia map (loaded on its own),
 * the picks' paintings as normal images, one sheet for each tab, the tabs.  Today
 * needs only the first and the images, so a map that is slow or broken never
 * takes the pick, Go or the settings away.
 */

import { StatusBar } from 'expo-status-bar';
import React, { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PickInfoSheet from '../components/PickInfoSheet';
import { TabSlider } from '../components/TabSlider';
import { DECK_SIZE } from '../deck';
import { placeOf } from '../map/atlas';
import { cameraAt, mapCamera, mapToScreen, share, tabAmount, type Screen } from '../map/camera';
import { loadMapCanvas } from '../map/loadMapCanvas';
import type { DeckStop } from '../map/MapCanvas';
import { regionOf } from '../map/regions';
import type { Town } from '../map/roads';
import { usePersonal } from '../PersonalProvider';
import type { Candidate } from '../rank';
import { ROW, TAB_BAR, todayStage } from '../taste/layout';
import { CALM_KEY, MAX_TEXT_SCALE, REGION_KEY, SHEET, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';
import type { PilotData } from '../types';
import { shownKey, useToday, type Today } from '../useToday';
import Hero from './Hero';
import { Chevron } from './icons';
import LunchTimeSheet from './LunchTimeSheet';
import MapSheet, { MAP_SHEET } from './MapSheet';
import PendingPill, { PENDING_HEIGHT } from './PendingPill';
import TodaySheet, { SIDE } from './TodaySheet';
import { useDayMap } from './useDayMap';
import { GLIDE, RELEASE, TODAY, useGlides, useSwipes } from './useMotion';
import YouSheet from './YouSheet';

const MapCanvas = lazy(loadMapCanvas);

const TABS = ['Map', 'Today', 'You'] as const;
/** Today's sheet before its first layout: a one-line title and a three-line caption. */
const SHEET_GUESS = 262;

/** If the map cannot load or draw, the rest of the screen carries on without it. */
class MapGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    console.warn('Nosh: the map could not be drawn.');
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Records that a pick is on screen: it stays put for this lunch and rests at later ones.  Draws nothing. */
function ShownMarker({ windowKey, pick }: { windowKey: string; pick: string }) {
  const { markShown } = usePersonal();
  const mark = useRef(markShown);
  useEffect(() => {
    mark.current = markShown;
  });
  useEffect(() => {
    mark.current(windowKey, pick).catch(() => {
      // Only means the dish may come back sooner.  No personal data in the log.
      console.warn('Nosh: could not save which dish was shown.');
    });
  }, [windowKey, pick]);
  return null;
}

/** `openToday` changes when a lunch reminder was tapped: the app then shows Today, whatever tab it was on. */
export default function HomeScreen({ openToday }: { openToday?: string }) {
  const { data } = usePersonal();
  const today = useToday();
  return data.ok && today ? <Home data={data.data} today={today} openToday={openToday} /> : null;
}

function Home({ data, today, openToday }: { data: PilotData; today: Today; openToday?: string }) {
  const { events, lunch } = usePersonal();
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 12);
  const { view, deck, index } = today;

  const [tabNow, setTabNow] = useState(TODAY);
  const [selected, setSelected] = useState<number | null>(null);
  const [info, setInfo] = useState<Candidate | null>(null);
  const [choosingTime, setChoosingTime] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(SHEET_GUESS + bottom);

  const top = insets.top + 8 + TAB_BAR;
  const screen: Screen = useMemo(
    () => ({ w, h, top, mapBottom: h - MAP_SHEET - bottom, youTop: Math.round(Math.max(top + 110, h * 0.3)) }),
    [w, h, top, bottom],
  );

  // --- The day's map, and where today's picks are on it.
  const map = useDayMap(deck);
  const covered = view.kind === 'facedown';
  const deckKey = deck.join(',');
  const stops = useMemo<(DeckStop | null)[]>(() => {
    const ids = deckKey ? deckKey.split(',').map(Number) : [];
    return Array.from({ length: DECK_SIZE + 1 }, (_, i) => {
      const dish = data.dishes[ids[i]];
      if (!dish) return null;
      const region = regionOf(ids[i], dish);
      const { x, y } = placeOf(ids[i], region);
      const road = map?.roads.find((r) => r.a === ids[i] || r.b === ids[i])?.path ?? null;
      // Face down, the camera must not lead to the dish's town.
      return covered ? { dishId: ids[i], region, x: 560, y: 800, road: null } : { dishId: ids[i], region, x, y, road };
    });
  }, [data, deckKey, map, covered]);
  const looks = stops.map((s) => (s ? REGION_KEY[s.region] : CALM_KEY));
  const look = looks[index] ?? CALM_KEY;

  // --- The camera.
  const tab = useSharedValue<number>(TODAY);
  const hop = useSharedValue(0);
  const from = useSharedValue(index);
  const to = useSharedValue(index);
  const hasRow = view.kind === 'pick';
  const pendingRoom = today.pending ? PENDING_HEIGHT + 10 : 0;
  const stage = todayStage({ width: w, height: h, top: top + pendingRoom, sheet: sheetHeight, row: hasRow || view.kind === 'leaving' ? ROW : 0 });
  const stageY = useSharedValue(stage.y);
  const stageSize = useSharedValue(stage.size);
  useEffect(() => {
    stageY.set(withTiming(stage.y, RELEASE));
    stageSize.set(withTiming(stage.size, RELEASE));
  }, [stage.y, stage.size, stageY, stageSize]);

  const points = useMemo(() => stops.map((s) => (s ? { x: s.x, y: s.y } : null)), [stops]);
  const camera = useDerivedValue(() =>
    cameraAt(
      screen,
      { y: stageY.get(), size: stageSize.get() },
      tab.get(),
      hop.get(),
      points[from.get()] ?? null,
      points[to.get()] ?? null,
    ),
  );
  const motion = useMemo(() => ({ camera, tab, hop, from, to }), [camera, tab, hop, from, to]);

  const { next, isGliding } = useGlides(today, motion);

  const goTo = useCallback(
    (n: number) => {
      tab.set(withTiming(n, GLIDE));
      setTabNow(n);
    },
    [tab],
  );
  const arriveAtTab = useCallback((n: number) => setTabNow(n), []);

  const opened = useRef(openToday);
  useEffect(() => {
    if (opened.current === openToday) return;
    opened.current = openToday;
    goTo(TODAY);
  }, [openToday, goTo]);

  const makeSwipe = useSwipes({
    screen, motion, index, canPass: view.kind === 'pick' && !today.busy, onTab: arriveAtTab, onNext: next,
  });
  const todaySwipe = makeSwipe(true);

  // --- What each layer does as the camera moves.
  const todayDrop = sheetHeight + ROW + 24;
  const todayLayer = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - tabAmount(tab.get(), TODAY)) * todayDrop }],
  }));
  const mapLayer = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - tabAmount(tab.get(), 0)) * (screen.h - screen.mapBottom + 24) }],
  }));
  const youLayer = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - tabAmount(tab.get(), 2)) * (screen.h - screen.youTop + 24) }],
  }));
  // The words belong to the pick in `index`.  They step aside during a glide, and
  // stay away until React has caught up with where the glide ended.
  const words = useAnimatedStyle(() => {
    const t = hop.get();
    let opacity = 1;
    if (from.get() === index) opacity = to.get() !== index ? Math.max(0, 1 - t * 2.5) : 1;
    else if (to.get() === index) opacity = Math.max(0, (t - 0.6) * 2.5);
    else if (from.get() === index + 1) opacity = 0;
    return { opacity };
  });

  // --- The Map tab.
  const towns = map?.towns ?? null;
  const selectedTown = towns?.find((t) => t.dishId === selected) ?? null;
  const pickInFront = view.kind === 'pick' || view.kind === 'leaving' ? view.pick : null;
  const todayDish = pickInFront?.dishId ?? (view.kind === 'going' ? view.go.dishId : null);
  const onTab = (n: number) => ({
    pointerEvents: tabNow === n ? ('box-none' as const) : ('none' as const),
    accessibilityElementsHidden: tabNow !== n,
    importantForAccessibility: tabNow === n ? ('auto' as const) : ('no-hide-descendants' as const),
  });

  const go = () => {
    if (!isGliding()) today.go();
  };
  const lightBar = tabNow === TODAY && look.on === '#ffffff';

  return (
    <GestureHandlerRootView style={[styles.fill, { backgroundColor: look.flood }]} testID="home">
      <StatusBar style={lightBar ? 'light' : 'dark'} />
      {pickInFront && tabNow === TODAY && <ShownMarker windowKey={lunch.key} pick={shownKey(pickInFront)} />}

      <GestureDetector gesture={makeSwipe(true)}>
        <View style={styles.fill} collapsable={false}>
          {map && (
            <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <MapGuard>
                <Suspense fallback={null}>
                  <MapCanvas
                    screen={screen}
                    motion={motion}
                    towns={map.towns}
                    roads={map.roads}
                    deck={stops}
                    tasted={map.tasted}
                    toTry={map.toTry}
                    selected={tabNow === 0 ? selected : null}
                    hidePicks={covered}
                  />
                </Suspense>
              </MapGuard>
            </View>
          )}
          <View style={StyleSheet.absoluteFill} {...onTab(TODAY)} pointerEvents="none">
            {stops.map((stop, i) => {
              // Passed picks stay mounted, so going back to them needs no loading.
              if (!stop) return null;
              const mine = i === index;
              const fresh = view.kind === 'going' && mine ? view.go.isNew : isNew(today, stop.dishId);
              return (
                <Hero
                  key={i}
                  screen={screen}
                  motion={motion}
                  index={i}
                  stop={stop}
                  name={data.dishes[stop.dishId].name}
                  look={REGION_KEY[stop.region]}
                  sticker={fresh ? 'New to you' : null}
                  pinned={mine && view.kind === 'going'}
                  faded={mine && view.kind === 'skipped'}
                  covered={covered}
                />
              );
            })}
          </View>
          {tabNow === 0 && towns && (
            <TownButtons
              screen={screen}
              towns={towns}
              hidePicks={covered}
              onSelect={(id) => setSelected((was) => (was === id ? null : id))}
            />
          )}
        </View>
      </GestureDetector>

      <Animated.View style={[styles.sheet, styles.cream, { paddingBottom: bottom }, mapLayer]} {...onTab(0)} testID="map-layer">
        <GestureDetector gesture={makeSwipe(true)}>
          <View collapsable={false}>
            <MapSheet
              data={data}
              towns={towns}
              picks={deck.length}
              hidePicks={covered}
              selected={selectedTown}
              isOnToday={selected !== null && selected === todayDish}
              width={w}
              onClose={() => setSelected(null)}
              onToday={() => goTo(TODAY)}
            />
          </View>
        </GestureDetector>
      </Animated.View>

      <Animated.View style={[styles.bottom, todayLayer]} {...onTab(TODAY)} testID="today-layer">
        {/* Round the whole layer, whatever Today is showing.  Only the slide bar comes before it. */}
        <GestureDetector gesture={todaySwipe}>
          <View collapsable={false}>
            {hasRow && view.kind === 'pick' && (
              <Animated.View style={[styles.row, words]}>
                <NextPill look={look} name={view.next?.dish.name ?? null} disabled={today.busy} onPress={next} />
                <Pressable
                  onPress={() => {
                    if (!isGliding()) today.notToday();
                  }}
                  disabled={today.busy}
                  style={styles.skip}
                  accessibilityRole="button"
                  accessibilityHint="No lunch from Nosh this time"
                  testID="not-today"
                >
                  <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.skipText, { color: look.on }]}>
                    Not today
                  </Txt>
                </Pressable>
              </Animated.View>
            )}
            <View
              style={[styles.todaySheet, { backgroundColor: look.sheet }]}
              onLayout={(e: LayoutChangeEvent) => setSheetHeight(Math.round(e.nativeEvent.layout.height))}
            >
              {looks.map((l, i) => (
                <SheetColor key={i} color={l.sheet} index={i} motion={motion} />
              ))}
              <Animated.View style={[styles.todayWords, { paddingBottom: bottom }, words]} testID="today-words">
                <TodaySheet
                  data={data}
                  today={today}
                  lunch={lunch}
                  events={events}
                  look={look}
                  width={w}
                  swipe={todaySwipe}
                  onGo={go}
                  onInfo={setInfo}
                  onTime={() => setChoosingTime(true)}
                />
              </Animated.View>
            </View>
          </View>
        </GestureDetector>
      </Animated.View>

      <Animated.View style={[styles.sheet, styles.cream, styles.clip, { top: screen.youTop }, youLayer]} {...onTab(2)} testID="you-layer">
        <GestureDetector gesture={makeSwipe(false)}>
          <View style={styles.fill} collapsable={false}>
            <YouSheet bottom={bottom} />
          </View>
        </GestureDetector>
      </Animated.View>

      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <TabSlider labels={TABS} tab={tab} selected={tabNow} onSelect={goTo} />
        {today.pending && tabNow === TODAY && (
          <GestureDetector gesture={makeSwipe(true)}>
            <View style={styles.pending} collapsable={false}>
              <PendingPill session={today.pending} />
            </View>
          </GestureDetector>
        )}
      </View>

      <PickInfoSheet c={info} day={lunch.day} onClose={() => setInfo(null)} />
      <LunchTimeSheet
        visible={choosingTime}
        isToday={lunch.isToday}
        minute={today.minute}
        earliest={lunch.earliestMinute}
        onClose={() => setChoosingTime(false)}
        onChange={today.setMinute}
      />
    </GestureHandlerRootView>
  );
}

const isNew = ({ taste }: Today, id: number) => !taste.liked.includes(id) && !taste.tried.includes(id);

function NextPill({ look, name, disabled, onPress }: { look: RegionKey; name: string | null; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.pill, { backgroundColor: look.sheet }]}
      accessibilityRole="button"
      accessibilityLabel={name ? `Another pick: ${name}` : 'Pass on this pick'}
      testID="another"
    >
      <View style={[styles.pillIcon, { backgroundColor: look.bar }]}>
        <Chevron way="up" color={look.onBar} size={8} weight={2.5} />
      </View>
      <Txt numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.pillText, { color: look.ink }]}>
        {name ? 'Swipe up for ' : 'Swipe up to pass'}
        {name && (
          <Txt w="bold" style={{ color: look.ink }}>
            {name}
          </Txt>
        )}
      </Txt>
    </Pressable>
  );
}

/** One pick's sheet color, blended in with the camera so the sheet never jumps color. */
function SheetColor({ color, index, motion }: { color: string; index: number; motion: { hop: SharedValue<number>; from: SharedValue<number>; to: SharedValue<number> } }) {
  const { hop, from, to } = motion;
  const style = useAnimatedStyle(() => ({ opacity: share(index, from.get(), to.get(), hop.get()) }));
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color }, style]} pointerEvents="none" />;
}

/** The towns as buttons over the drawn map: what a finger and VoiceOver use, since the drawing has neither. */
function TownButtons({ screen, towns, hidePicks, onSelect }: { screen: Screen; towns: readonly Town[]; hidePicks: boolean; onSelect: (id: number | null) => void }) {
  const camera = mapCamera(screen);
  const reach = 100 * camera.s;
  const isPick = (t: Town) => !hidePicks && t.pick >= 0;
  const order = (t: Town) => (isPick(t) ? t.pick : t.tried ? 10 : 20);
  const say = (t: Town) => (isPick(t) ? 'today’s pick' : t.tried ? 'yours' : 'still in pencil');
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => onSelect(null)} accessible={false} testID="map-blank" />
      {[...towns]
        .sort((a, b) => order(a) - order(b))
        .map((t) => {
          const p = mapToScreen(screen, camera, t);
          return (
            <Pressable
              key={t.dishId}
              onPress={() => onSelect(t.dishId)}
              style={[styles.town, { left: p.x - reach, top: p.y - reach, width: reach * 2, height: reach * 2 + 20 }]}
              accessibilityRole="button"
              accessibilityLabel={`${t.name}, ${say(t)}`}
              testID={`town-${t.dishId}`}
            />
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: 'absolute', left: 16, right: 16, alignItems: 'center', gap: 10 },
  pending: { maxWidth: '100%' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26 },
  cream: { backgroundColor: SHEET },
  clip: { overflow: 'hidden' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  row: {
    height: ROW, paddingBottom: 12, paddingLeft: 16, paddingRight: 12, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 8,
  },
  pill: { height: 44, borderRadius: 22, paddingLeft: 6, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 9, flexShrink: 1 },
  pillIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 14.5, flexShrink: 1 },
  skip: { height: 44, paddingHorizontal: 8, justifyContent: 'center' },
  skipText: { fontSize: 14.5, textDecorationLine: 'underline' },
  todaySheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden' },
  todayWords: { paddingTop: 14, paddingHorizontal: SIDE },
  town: { position: 'absolute' },
});
