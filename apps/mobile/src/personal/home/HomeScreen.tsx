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
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import AreaPill from '../area/AreaPill';
import AreaSheet from '../area/AreaSheet';
import { FIRST_AREA } from '../area/areas';
import { lunchDay, nextPickLine, payoff } from '../afterLunch/logic';
import PickInfoSheet from '../components/PickInfoSheet';
import { TabSlider } from '../components/TabSlider';
import { DECK_SIZE } from '../deck';
import { sessionFor } from '../events';
import { localDate } from '../mealWindow';
import { placeOf } from '../map/atlas';
import { cameraAt, mapCamera, mapToScreen, share, tabAmount, type Screen } from '../map/camera';
import type { NamePlaces } from '../map/labels';
import { loadMapCanvas } from '../map/loadMapCanvas';
import type { DeckStop } from '../map/MapCanvas';
import { regionOf, type RegionName } from '../map/regions';
import type { Town } from '../map/roads';
import { usePersonal } from '../PersonalProvider';
import type { Candidate } from '../rank';
import { ROW, TAB_BAR, todayStage } from '../taste/layout';
import { CALM_KEY, MAX_TEXT_SCALE, REGION_KEY, SHEET, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';
import type { PilotData, Restaurant } from '../types';
import { useLunch, useQuestions } from '../source';
import { shownKey, type Today } from '../useToday';
import Hero from './Hero';
import { Chevron } from './icons';
import { AskSheet, OtherPanel, PayoffSheet, QUESTIONS } from './LunchSheets';
import LunchTimeSheet from './LunchTimeSheet';
import MapGuard from './MapGuard';
import MapSheet, { MAP_SHEET } from './MapSheet';
import PendingPill, { PENDING_HEIGHT } from './PendingPill';
import TodaySheet, { SIDE, Title } from './TodaySheet';
import TownButtons from './TownButtons';
import { DOUBLE_TAP_MS } from './useAfterLunch';
import { useDayMap, type DayMap } from './useDayMap';
import { GLIDE, RELEASE, TODAY, YOU, useGlides, useSwipes } from './useMotion';
import YouSheet from './YouSheet';

const MapCanvas = lazy(loadMapCanvas);

const TABS = ['Map', 'Today', 'You'] as const;
/** Today's sheet before its first layout: a one-line title and a three-line caption. */
const SHEET_GUESS = 262;
/** The payoff's sheet before its first layout. */
const PAYOFF_GUESS = 372;
/** The camera has started to pull back; now the town may turn to color. */
const REVEAL_AFTER = 450;
/** Stands for a dish that is not in the data: a pencil bowl. */
const UNKNOWN_DISH = -1;

/** Records that a pick is on screen: it stays put for this lunch and rests at later ones.  Draws nothing. */
function ShownMarker({ windowKey, pick, place }: { windowKey: string; pick: string; place: Restaurant }) {
  const { markShown } = usePersonal();
  const mark = useRef(markShown);
  useEffect(() => {
    mark.current = markShown;
  });
  useEffect(() => {
    mark.current(windowKey, pick, place).catch(() => {
      // Only means the dish may come back sooner.  No personal data in the log.
      console.warn('Nosh: could not save which dish was shown.');
    });
  }, [windowKey, pick, place]);
  return null;
}

export interface HomeProps {
  /** Changes when a lunch reminder was tapped: the app then shows Today, whatever tab it was on. */
  openToday?: string;
  /** A lunch window to ask about; anything after "~" only makes a second tap on the same one count. */
  askAbout?: string;
  /** Straight from onboarding: start on the map and fly to the first pick. */
  arrive?: boolean;
  /** Changes when the onboarding preview ended: You then says so. */
  previewed?: string;
}

export default function HomeScreen(props: HomeProps) {
  const { data } = usePersonal();
  const today = useLunch();
  return data.ok && today ? <Home data={data.data} today={today} {...props} /> : null;
}

function Home({ data, today, openToday, askAbout, arrive = false, previewed }: HomeProps & { data: PilotData; today: Today }) {
  const { events, lunch, now, settings, area, elsewhere, moved, seenMove } = usePersonal();
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 12);
  const { view, deck, index } = today;
  const today0 = localDate(now);

  const [tabNow, setTabNow] = useState(arrive ? 0 : TODAY);
  const [selected, setSelected] = useState<number | null>(null);
  const [info, setInfo] = useState<Candidate | null>(null);
  const [choosingArea, setChoosingArea] = useState(false);
  const [choosingTime, setChoosingTime] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(SHEET_GUESS + bottom);

  const top = insets.top + 8 + TAB_BAR;
  const screen: Screen = useMemo(
    () => ({ w, h, top, mapBottom: h - MAP_SHEET - bottom, youTop: Math.round(Math.max(top + 110, h * 0.3)) }),
    [w, h, top, bottom],
  );

  // --- After lunch: the questions take Today's place, and the payoff the Map tab's sheet.
  // `leaving` keeps their words on the sheet while it slides away.
  const [leaving, setLeaving] = useState(false);
  const [payoffHeight, setPayoffHeight] = useState(PAYOFF_GUESS + bottom);
  const leaveRef = useRef<(n: number) => void>(() => undefined);
  const after = useQuestions({
    data, busy: today.busy, run: today.run, toToday: () => leaveRef.current(TODAY), toMap: () => leaveRef.current(0),
  });
  const { step, session: asked } = after;
  /** The lunch whose question the day's end closed.  Once eaten it has no pill of its own, so "Did you enjoy it?" would be out of reach. */
  const [cutOff, setCutOff] = useState<string | null>(null);
  const pending = useMemo(() => {
    const s = cutOff === null ? null : sessionFor(events, cutOff);
    return s?.confirm?.dishName && !s.enjoy ? s : today.pending;
  }, [events, cutOff, today.pending]);
  const paid = step === 'payoff';
  const asking = step !== null && !paid;
  const go0 = asked?.go ?? null;
  const eaten = asked?.confirm?.outcome === 'didnt_go' ? null : (asked?.confirm ?? null);
  /** The dish the questions are about, in the middle of Today in place of the pick. */
  const front = useMemo(() => {
    if (!go0) return null;
    const known = eaten ? eaten.dishId : go0.dishId;
    const id = known !== null && data.dishes[known] ? known : UNKNOWN_DISH;
    const placed = id !== UNKNOWN_DISH ? id : go0.dishId;
    const dish = data.dishes[placed];
    const region = dish ? regionOf(placed, dish) : null;
    return region && { dishId: id, region, ...pointOf(placed, region), road: null, name: eaten?.dishName ?? go0.dishName };
  }, [data, go0, eaten]);
  const askLook = front ? REGION_KEY[front.region] : CALM_KEY;

  // --- The day's map, and where today's picks are on it.
  const [names, setNames] = useState<NamePlaces | null>(null);
  const map = useDayMap(deck, eaten?.dishId ?? null, view.kind === 'waiting');
  // The map as it was before the answers, so that the town turns to color in front of the user.
  const [held, setHeld] = useState<DayMap | null>(null);
  const drawn = (step !== null && held) || map;
  const faceDown = view.kind === 'facedown';
  const showFront = front !== null && !(paid && leaving);
  const covered = faceDown && !showFront;
  const deckKey = deck.join(',');
  const stops = useMemo<(DeckStop | null)[]>(() => {
    const ids = deckKey ? deckKey.split(',').map(Number) : [];
    return Array.from({ length: DECK_SIZE + 1 }, (_, i) => {
      if (showFront && i === index) return front;
      const dish = data.dishes[ids[i]];
      if (!dish) return null;
      const region = regionOf(ids[i], dish);
      const { x, y } = placeOf(ids[i], region);
      const road = map?.roads.find((r) => r.a === ids[i] || r.b === ids[i])?.path ?? null;
      // Face down, the camera must not lead to the dish's town.
      return faceDown ? { dishId: ids[i], region, x: 560, y: 800, road: null } : { dishId: ids[i], region, x, y, road };
    });
  }, [data, deckKey, map, faceDown, showFront, front, index]);
  const looks = stops.map((s) => (s ? REGION_KEY[s.region] : CALM_KEY));
  const look = looks[index] ?? CALM_KEY;

  // --- The camera.
  const tab = useSharedValue<number>(arrive ? 0 : TODAY);
  const hop = useSharedValue(0);
  const from = useSharedValue(index);
  const to = useSharedValue(index);
  const hasRow = view.kind === 'pick' && !asking;
  const question = step === 'enjoy' || step === 'didnt' ? QUESTIONS[step] : QUESTIONS.ate;
  const questionSize = Math.round(Math.min(86, w * 0.215, h * 0.1));
  // Under the tabs there is room for one line, and an unanswered lunch goes first.  After Go, the area no longer matters.
  const open = view.kind !== 'going' && view.kind !== 'leaving';
  // A pick from across the border is not from the area, so then the note would be wrong.
  const outside = (view.kind === 'pick' || view.kind === 'facedown') && (view.pick.restaurant.area ?? FIRST_AREA) !== area.id;
  const notice = today.notice ?? null;
  const areaNote = notice !== null || !open || pending || outside ? null : elsewhere !== null || moved ? `Picks are from ${area.name}` : null;
  const pendingRoom = asking ? questionSize * 2 + 8 : pending || notice || areaNote ? PENDING_HEIGHT + 10 : 0;
  const stage = todayStage({ width: w, height: h, top: top + pendingRoom, sheet: sheetHeight, row: hasRow ? ROW : 0 });
  const stageY = useSharedValue(stage.y);
  const stageSize = useSharedValue(stage.size);
  useEffect(() => {
    stageY.set(withTiming(stage.y, RELEASE));
    stageSize.set(withTiming(stage.size, RELEASE));
  }, [stage.y, stage.size, stageY, stageSize]);

  const points = useMemo(() => stops.map((s) => (s ? { x: s.x, y: s.y } : null)), [stops]);
  // The payoff's sheet is taller than the Map tab's: move the map so that the new town shows above it.
  const lift = useSharedValue(0);
  const townY = front ? mapToScreen(screen, mapCamera(screen), front).y : 0;
  const liftTo = paid && !leaving ? Math.min(Math.max(townY, top + 70), h - payoffHeight - 90) - townY : 0;
  useEffect(() => {
    lift.set(withTiming(liftTo, GLIDE));
  }, [lift, liftTo]);
  const camera = useDerivedValue(() => {
    const c = cameraAt(
      screen,
      { y: stageY.get(), size: stageSize.get() },
      tab.get(),
      hop.get(),
      points[from.get()] ?? null,
      points[to.get()] ?? null,
    );
    return { x: c.x, y: c.y - (lift.get() * tabAmount(tab.get(), 0)) / c.s, s: c.s };
  });
  const motion = useMemo(() => ({ camera, tab, hop, from, to }), [camera, tab, hop, from, to]);

  const { next, isGliding } = useGlides(today, motion);

  const goTo = useCallback(
    (n: number) => {
      tab.set(withTiming(n, GLIDE));
      setTabNow(n);
    },
    [tab],
  );

  /** When the questions last closed: the slide bar comes back where their buttons were. */
  const closedAt = useRef(0);
  const flying = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { open: openQuestions, close: closeQuestions } = after;
  const endQuestions = useCallback(() => {
    clearTimeout(closing.current);
    closedAt.current = Date.now();
    closeQuestions();
    setLeaving(false);
    setHeld(null);
  }, [closeQuestions]);
  const ask = (windowKey: string) => {
    if (!openQuestions(windowKey)) {
      select(TODAY); // a link to a lunch that has not come yet, or that has no pick
      return;
    }
    clearTimeout(closing.current);
    setLeaving(false);
    setHeld(map);
    if (tabNow !== TODAY) goTo(TODAY);
  };
  /** Off to tab `n`: whatever question is open closes, once it is out of sight. */
  const leave = (n: number) => {
    clearTimeout(flying.current); // the user chose a tab before the flight from onboarding began
    if (step === null) return;
    if (n === (paid ? 0 : TODAY)) {
      endQuestions();
      return;
    }
    setLeaving(true);
    clearTimeout(closing.current);
    closing.current = setTimeout(endQuestions, GLIDE.duration);
  };
  const select = (n: number) => {
    leave(n);
    goTo(n);
  };
  /** A new day, or the next lunch's turn: an open question makes way for the pick, and saves nothing. */
  const endDay = () => {
    if (step === null) return;
    setCutOff(asked?.windowKey ?? null); // also when "I ate it" is still being saved
    endQuestions();
  };
  const askRef = useRef(ask);
  const endDayRef = useRef(endDay);
  useEffect(() => {
    leaveRef.current = select;
    askRef.current = ask;
    endDayRef.current = endDay;
  });
  const dayNow = `${today0} ${lunch.key}`;
  const dayWas = useRef(dayNow);
  useEffect(() => {
    if (dayWas.current === dayNow) return;
    dayWas.current = dayNow;
    endDayRef.current();
  }, [dayNow]);
  useEffect(() => () => clearTimeout(closing.current), []);
  const arriveAtTab = (n: number) => {
    if (n !== tabNow) leave(n);
    setTabNow(n);
  };

  useEffect(() => {
    if (!paid) return;
    const pullBack = setTimeout(() => goTo(0), 0);
    const reveal = setTimeout(() => setHeld(null), REVEAL_AFTER);
    return () => {
      clearTimeout(pullBack);
      clearTimeout(reveal);
    };
  }, [paid, goTo]);

  const opened = useRef(openToday);
  useEffect(() => {
    if (opened.current === openToday) return;
    opened.current = openToday;
    if (openToday !== undefined) leaveRef.current(TODAY);
  }, [openToday]);
  useEffect(() => {
    if (askAbout !== undefined) askRef.current(askAbout.split('~')[0]);
  }, [askAbout]);
  useEffect(() => {
    if (previewed !== undefined) leaveRef.current(YOU);
  }, [previewed]);

  // From onboarding: the map with the pinned dishes first, then down to the pick, face up.
  const turnOver = useRef(faceDown ? today.turnOver : null);
  useEffect(() => {
    if (!arrive) return;
    turnOver.current?.();
    flying.current = setTimeout(() => goTo(TODAY), 900);
    return () => clearTimeout(flying.current);
  }, [arrive, goTo]);

  const makeSwipe = useSwipes({
    screen, motion, index, canPass: view.kind === 'pick' && !today.busy && step === null, onTab: arriveAtTab, onNext: next,
  });
  const todaySwipe = makeSwipe(true);

  // --- What each layer does as the camera moves.
  const todayDrop = sheetHeight + ROW + 24;
  const todayLayer = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - tabAmount(tab.get(), TODAY)) * todayDrop }],
  }));
  const mapDrop = paid ? screen.h * 0.8 : screen.h - screen.mapBottom + 24;
  const mapLayer = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - tabAmount(tab.get(), 0)) * mapDrop }],
  }));
  const youLayer = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - tabAmount(tab.get(), 2)) * (screen.h - screen.youTop + 24) }],
  }));
  const askLayer = useAnimatedStyle(() => ({ opacity: Math.max(0, tabAmount(tab.get(), TODAY) * 2 - 1) }));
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
  const isPick = (t: Town) => !faceDown && t.pick >= 0;
  /** Kept while nothing changes: the tap areas are worked out from it. */
  const inOrder = useMemo(() => {
    const order = (t: Town) => (!faceDown && t.pick >= 0 ? t.pick : t.tried ? 10 : 20);
    return towns && [...towns].sort((a, b) => order(a) - order(b));
  }, [towns, faceDown]);
  const say = (t: Town) => (isPick(t) ? 'today’s pick' : t.tried ? 'yours' : 'still in pencil');
  const todayDish = pickInFront?.dishId ?? (view.kind === 'going' ? view.go.dishId : null);
  const onTab = (n: number) => ({
    pointerEvents: tabNow === n ? ('box-none' as const) : ('none' as const),
    accessibilityElementsHidden: tabNow !== n,
    importantForAccessibility: tabNow === n ? ('auto' as const) : ('no-hide-descendants' as const),
  });

  const go = () => {
    if (!isGliding() && Math.abs(Date.now() - closedAt.current) >= DOUBLE_TAP_MS) today.go();
  };
  const nextLine = nextPickLine({ windowKey: step === null ? lunch.key : (asked?.windowKey ?? lunch.key), lunch, now, reminder: settings.reminder, events });
  const atlas = map?.atlas ?? null;
  const result = useMemo(
    () => (paid && asked ? payoff(data, atlas, events, settings.seeds, asked, after.partial) : null),
    [paid, asked, data, atlas, events, settings.seeds, after.partial],
  );
  const lightBar = tabNow === TODAY && look.on === '#ffffff';

  return (
    <GestureHandlerRootView style={[styles.fill, { backgroundColor: look.flood }]} testID="home">
      <StatusBar style={lightBar ? 'light' : 'dark'} />
      {/* Not while a question covers the pick: after 3 PM it is one the user has not seen yet. */}
      {pickInFront && tabNow === TODAY && step === null && <ShownMarker key={String(lunch.isToday)} windowKey={lunch.key} pick={shownKey(pickInFront)} place={pickInFront.restaurant} />}

      <GestureDetector gesture={makeSwipe(true)}>
        <View style={styles.fill} collapsable={false}>
          {drawn && (
            <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <MapGuard>
                <Suspense fallback={null}>
                  <MapCanvas
                    screen={screen}
                    motion={motion}
                    towns={drawn.towns}
                    roads={drawn.roads}
                    deck={stops}
                    tasted={drawn.tasted}
                    toTry={drawn.toTry}
                    selected={tabNow === 0 && !paid ? selected : null}
                    hidePicks={faceDown}
                    onNames={setNames}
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
              const own = showFront && mine;
              const fresh = own ? false : view.kind === 'going' && mine ? view.go.isNew : isNew(today, stop.dishId);
              return (
                <Hero
                  key={i}
                  screen={screen}
                  motion={motion}
                  index={i}
                  stop={stop}
                  name={own ? front.name : data.dishes[stop.dishId].name}
                  look={REGION_KEY[stop.region]}
                  sticker={fresh ? 'New to you' : null}
                  pinned={mine && !own && (view.kind === 'going' || view.kind === 'leaving')}
                  faded={mine && !own && view.kind === 'skipped'}
                  covered={covered}
                />
              );
            })}
          </View>
          {asking && (
            <Animated.View style={[styles.question, { top: top + 8 }, askLayer]} pointerEvents="none">
              <Txt w="display" allowFontScaling={false} accessibilityRole="header" testID="question"
                style={{ fontSize: questionSize, lineHeight: Math.round(questionSize * 1.02), paddingBottom: questionSize * 0.12, letterSpacing: questionSize * -0.04, color: look.on }}>
                {question}
              </Txt>
            </Animated.View>
          )}
          {tabNow === 0 && inOrder && !paid && (
            <TownButtons
              screen={screen}
              towns={inOrder}
              names={names}
              say={say}
              onSelect={(id) => setSelected((was) => (was === id ? null : id))}
            />
          )}
        </View>
      </GestureDetector>

      <Animated.View style={[styles.sheet, styles.cream, { paddingBottom: result ? 0 : bottom }, mapLayer]} {...onTab(0)} testID="map-layer">
        <GestureDetector gesture={makeSwipe(true)}>
          <View collapsable={false} testID="map-card">
            {result ? (
              <View
                style={[styles.payoff, { backgroundColor: askLook.sheet, paddingBottom: bottom }]}
                onLayout={(e: LayoutChangeEvent) => setPayoffHeight(Math.round(e.nativeEvent.layout.height))}
                testID="payoff"
              >
                <PayoffSheet
                  result={result}
                  look={askLook}
                  width={w - 2 * SIDE}
                  nextLine={nextLine}
                  stickerLeft={(front?.x ?? 0) > 560}
                  mainLabel={asked?.windowKey === lunch.key ? 'Back to Today' : lunch.isToday ? 'Today’s pick' : 'Tomorrow’s pick'}
                  lunch={after}
                />
              </View>
            ) : (
            <MapSheet
              data={data}
              towns={towns}
              picks={deck.length}
              hidePicks={faceDown}
              selected={selectedTown}
              isOnToday={selected !== null && selected === todayDish}
              width={w}
              onClose={() => setSelected(null)}
              onToday={() => goTo(TODAY)}
            />
            )}
          </View>
        </GestureDetector>
      </Animated.View>

      <Animated.View style={[styles.bottom, todayLayer]} {...onTab(TODAY)} testID="today-layer">
        {/* Round the whole layer, whatever Today is showing.  Only the slide bar comes before it. */}
        <GestureDetector gesture={todaySwipe}>
          <View collapsable={false}>
            {hasRow && (
              <Animated.View style={[styles.row, words]}>
                <NextPill look={look} name={view.kind === 'pick' ? (view.next?.dish.name ?? null) : null} more={view.kind === 'pick' && view.more === true} disabled={today.busy} onPress={next} />
                <Pressable
                  onPress={() => {
                    if (!isGliding()) today.notToday();
                  }}
                  disabled={today.busy}
                  style={[styles.skip, { backgroundColor: look.flood }]}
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
                {asking && asked ? (
                  <AskSheet lunch={after} session={asked} look={look} width={w - 2 * SIDE} day={lunchDay(asked.windowKey, today0)} nextLine={nextLine} />
                ) : (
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
                  firstPick={arrive}
                  nextLine={nextLine}
                  onBack={() => ask(lunch.key)}
                />
                )}
              </Animated.View>
              {/* The words above are away until the server has the next pick. */}
              {today.passing && (
                <View style={styles.passing} pointerEvents="none" accessibilityLiveRegion="polite" testID="passing">
                  <Title name="One moment" look={look} width={w - 2 * SIDE} />
                  <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.passingText, { color: look.soft }]}>
                    Finding another pick.
                  </Txt>
                </View>
              )}
            </View>
          </View>
        </GestureDetector>
      </Animated.View>

      <Animated.View style={[styles.sheet, styles.cream, styles.clip, { top: screen.youTop }, youLayer]} {...onTab(2)} testID="you-layer">
        <GestureDetector gesture={makeSwipe(false)}>
          <View style={styles.fill} collapsable={false}>
            <YouSheet bottom={bottom} previewed={previewed !== undefined} />
          </View>
        </GestureDetector>
      </Animated.View>

      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <TabSlider labels={TABS} tab={tab} selected={tabNow} onSelect={select} />
        {notice && tabNow === TODAY && step === null && (
          <GestureDetector gesture={makeSwipe(true)}>
            <View style={styles.pending} collapsable={false}>
              <AreaPill {...notice} />
            </View>
          </GestureDetector>
        )}
        {pending && !notice && tabNow === TODAY && step === null && (
          <GestureDetector gesture={makeSwipe(true)}>
            <View style={styles.pending} collapsable={false}>
              <PendingPill session={pending} today={today0} onPress={() => ask(pending.windowKey)} />
            </View>
          </GestureDetector>
        )}
        {areaNote !== null && tabNow === TODAY && step === null && (
          <GestureDetector gesture={makeSwipe(true)}>
            <View style={styles.pending} collapsable={false}>
              <AreaPill
                text={areaNote}
                why={elsewhere !== null ? `No dishes ${elsewhere} yet` : 'You are in another area now'}
                onPress={() => {
                  seenMove();
                  setChoosingArea(true);
                }}
              />
            </View>
          </GestureDetector>
        )}
      </View>

      {step === 'other' && !leaving && asked?.go && (
        <OtherPanel data={data} lunch={after} restaurant={asked.go.restaurant} top={insets.top + 8} bottom={bottom} />
      )}
      <PickInfoSheet c={info} day={lunch.day} onClose={() => setInfo(null)} />
      <AreaSheet visible={choosingArea} onClose={() => setChoosingArea(false)} />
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

const pointOf = (id: number, region: RegionName) => {
  const { x, y } = placeOf(id, region);
  return { x, y };
};

const isNew = ({ taste }: Today, id: number) => !taste.liked.includes(id) && !taste.tried.includes(id);

function NextPill({ look, name, more, disabled, onPress }: { look: RegionKey; name: string | null; more: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.pill, { backgroundColor: look.sheet }]}
      accessibilityRole="button"
      accessibilityLabel={name ? `Another pick: ${name}` : more ? 'Another pick' : 'Pass on this pick'}
      testID="another"
    >
      <View style={[styles.pillIcon, { backgroundColor: look.bar }]}>
        <Chevron way="up" color={look.onBar} size={8} weight={2.5} />
      </View>
      <Txt numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.pillText, { color: look.ink }]}>
        {name ? 'Swipe up for ' : more ? 'Swipe up for another' : 'Swipe up to pass'}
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
  skip: { height: 44, borderRadius: 22, paddingHorizontal: 8, justifyContent: 'center' },
  skipText: { fontSize: 14.5, textDecorationLine: 'underline' },
  todaySheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden' },
  todayWords: { paddingTop: 14, paddingHorizontal: SIDE },
  passing: { position: 'absolute', top: 14, left: SIDE, right: SIDE, gap: 10 },
  passingText: { fontSize: 16, lineHeight: 21 },
  question: { position: 'absolute', left: SIDE, right: 0 },
  payoff: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 14, paddingHorizontal: SIDE },
});
