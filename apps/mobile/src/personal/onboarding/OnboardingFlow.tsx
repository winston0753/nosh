/**
 * Onboarding in the taste map design (D067): welcome, the lunch area, pin the
 * dishes you love, the lunch nudge, then the home screen flies to the first pick.  Opened from You, it
 * is only the pinning.
 *
 * What it saves goes through `usePersonal`, and what it asks iOS goes through
 * `remind` and `locate`, so the preview can run the same screens and touch neither.
 */

import { StatusBar } from 'expo-status-bar';
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Image, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Area } from '../area/areas';
import type { Found } from '../area/phone';
import { searchDishes } from '../data';
import { dishCut } from '../dishCuts';
import BigBar from '../home/BigBar';
import DishCut from '../home/DishCut';
import { Check, Chevron, Magnifier } from '../home/icons';
import MapGuard from '../home/MapGuard';
import Sticker from '../home/Sticker';
import TownButtons from '../home/TownButtons';
import { useAtlas } from '../home/useDayMap';
import { GLIDE } from '../home/useMotion';
import { mapCamera, mapToScreen, type Screen } from '../map/camera';
import { loadMapCanvas } from '../map/loadMapCanvas';
import { REGION_NAMES, type RegionName } from '../map/regions';
import { dayRoads, type Town } from '../map/roads';
import { usePersonal } from '../PersonalProvider';
import { formatReminderTime, shiftReminder, type ReminderSettings } from '../reminder';
import { TAB_BAR } from '../taste/layout';
import { CREAM, INK, MAX_TEXT_SCALE, ORANGE, REGION_FILL, REGION_KEY, RULE, SHEET, SOFT } from '../taste/theme';
import Txt, { useFace } from '../taste/Txt';
import type { PilotData } from '../types';
import AreaStep from './AreaStep';
import {
  cheer, helloCamera, helloRoad, nudgeCamera, OFFERED, pinnedRegions, pinTowns, stickerDishes, togglePin,
} from './logic';

const MapCanvas = lazy(loadMapCanvas);
const PIN = require('../../../assets/taste/pin.png');
const BOWL = require('../../../assets/taste/bowl.png');

const SIDE = 20;
/** The pinning sheet without the home indicator's space.  Fixed, so that the map can be placed without measuring. */
const PIN_SHEET = 276;
const NUDGE_SHEET = 322;
const TILE = 78;
const ALL_REGIONS: ReadonlySet<RegionName> = new Set(REGION_NAMES);
const NO_REGIONS: ReadonlySet<RegionName> = new Set();
const ROAD = [helloRoad()];
const NUDGE = REGION_KEY['Curry and comfort'].sheet;
/** Paintings that look good on the welcome, best first; any painted dish does otherwise. */
const WELCOME = /^(pad thai|tonkotsu ramen|pho ga|bibimbap)$/i;

type Step = 'welcome' | 'area' | 'pins' | 'nudge';

interface Props {
  data: PilotData;
  /** Only the pinning, for someone already set up. */
  editing: boolean;
  /** Turns the reminder on, asking iOS if needed; false when it may not. */
  remind: (reminder: ReminderSettings) => Promise<boolean>;
  /** Finds the lunch area from the phone's location, asking iOS if needed. */
  locate: (ready: readonly Area[]) => Promise<Found>;
  /** Everything is saved. */
  onDone: () => void;
  /** Leave without saving, where there is something to go back to. */
  onCancel?: () => void;
}

export default function OnboardingFlow({ data, editing, remind, locate, onDone, onCancel }: Props) {
  const { settings, updateSettings } = usePersonal();
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 12);
  const [step, setStep] = useState<Step>(editing ? 'pins' : 'welcome');
  const [pins, setPins] = useState<number[]>(settings.seeds);
  const [query, setQuery] = useState<string | null>(null);
  const [reminder, setReminder] = useState(settings.reminder);
  const [busy, setBusy] = useState(false);
  const { dishes } = data;

  // --- The map behind every step.
  const atlas = useAtlas();
  const top = insets.top + 8 + TAB_BAR;
  const screen: Screen = useMemo(
    () => ({ w, h, top, mapBottom: h - PIN_SHEET - bottom, youTop: h }),
    [w, h, top, bottom],
  );
  const nudgeScreen: Screen = useMemo(() => ({ ...screen, mapBottom: h - NUDGE_SHEET - bottom }), [screen, h, bottom]);
  const towns = useMemo(() => (atlas ? pinTowns(atlas, data, pins) : []), [atlas, data, pins]);
  const roads = useMemo(() => (atlas ? dayRoads(atlas, towns) : []), [atlas, towns]);
  const regions = useMemo(() => (atlas ? pinnedRegions(atlas, pins) : NO_REGIONS), [atlas, pins]);
  const nudge = nudgeCamera(nudgeScreen, towns, pins);
  const target = step === 'welcome' ? helloCamera(screen) : step === 'nudge' ? nudge.camera : mapCamera(screen);

  const x = useSharedValue(target.x);
  const y = useSharedValue(target.y);
  const s = useSharedValue(target.s);
  useEffect(() => {
    x.set(withTiming(target.x, GLIDE));
    y.set(withTiming(target.y, GLIDE));
    s.set(withTiming(target.s, GLIDE));
  }, [target.x, target.y, target.s, x, y, s]);
  const camera = useDerivedValue(() => ({ x: x.get(), y: y.get(), s: s.get() }));
  const tab = useSharedValue(0);
  const hop = useSharedValue(0);
  const from = useSharedValue(0);
  const to = useSharedValue(0);
  const motion = useMemo(() => ({ camera, tab, hop, from, to }), [camera, tab, hop, from, to]);

  const toggle = (id: number) => setPins((was) => togglePin(was, id));

  // --- Saving: the same settings, in the same order, as the screens before these.
  // Once saved or left, it stays locked while the screen closes: a second tap would go back twice.
  const locked = useRef(false);
  const guarded = async (save: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await save();
    } catch {
      locked.current = false;
      setBusy(false);
      Alert.alert('Could not save', 'Please try again.');
    }
  };
  const cancel = () => {
    if (locked.current) return;
    locked.current = true;
    onCancel?.();
  };
  const finish = (on: boolean) =>
    guarded(async () => {
      const next = { ...(on ? reminder : settings.reminder), enabled: on };
      await updateSettings({ seeds: pins, onboarded: true, reminder: next });
      if (on && !(await remind(next))) {
        await updateSettings({ reminder: { ...next, enabled: false } });
        Alert.alert(
          'Reminder is off',
          'Notifications are not allowed for Nosh. You can allow them in iOS Settings and turn the lunch nudge on in You.',
        );
      }
      onDone();
    });
  const saveEdit = () =>
    guarded(async () => {
      await updateSettings({ seeds: pins });
      onDone();
    });

  const back = step === 'nudge' ? () => setStep('pins') : editing ? cancel : () => setStep(step === 'pins' ? 'area' : 'welcome');
  const welcome = step === 'welcome';

  return (
    <View style={[styles.fill, styles.paper]} testID="onboarding">
      <StatusBar style="dark" />
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <MapGuard>
          <Suspense fallback={null}>
            <MapCanvas
              screen={step === 'nudge' ? nudgeScreen : screen}
              motion={motion}
              towns={welcome ? NO_TOWNS : towns}
              roads={welcome ? ROAD : roads}
              deck={NO_DECK}
              tasted={welcome ? ALL_REGIONS : regions}
              toTry={null}
              bare={welcome}
              selected={null}
              hidePicks
            />
          </Suspense>
        </MapGuard>
      </View>
      {step === 'pins' && (
        <TownButtons
          screen={screen}
          towns={towns}
          say={(t) => (t.loved ? 'pinned. Tap to take the pin out' : 'tap to pin')}
          onSelect={(id) => {
            if (id !== null) toggle(id);
          }}
        />
      )}

      {welcome && <Welcome data={data} width={w} height={h} top={insets.top} bottom={bottom} onStart={() => setStep('area')} />}

      {step === 'nudge' && nudge.town && <TimeSticker reminder={reminder} town={nudge.town} screen={nudgeScreen} camera={nudge.camera} />}

      {!welcome && (
        <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
          <View style={styles.progress}>
            <Pressable onPress={back} disabled={busy} style={styles.back} accessibilityRole="button"
              accessibilityLabel={editing ? 'Back without saving' : 'Back'} testID="onboarding-back">
              <Chevron way="left" color={INK} size={11} weight={3} />
            </Pressable>
            {editing ? (
              <Txt w="display" allowFontScaling={false} style={styles.topTitle}>Dishes you love</Txt>
            ) : (
              <Dots at={step === 'area' ? 1 : step === 'pins' ? 2 : 3} />
            )}
          </View>
        </View>
      )}

      {step === 'area' && <AreaStep height={PIN_SHEET + bottom} locate={locate} onNext={() => setStep('pins')} />}

      {step === 'pins' && (
        <View style={[styles.sheet, { height: PIN_SHEET + bottom, backgroundColor: SHEET }]} testID="pin-sheet">
          <Txt w="display" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={styles.h1} accessibilityRole="header">
            Tap the dishes you love
          </Txt>
          <Stickers data={data} pins={pins} onFind={() => setQuery('')} onToggle={toggle} />
          {editing ? (
            <BigBar label="Done" fill={INK} ink={CREAM} disabled={busy} onPress={saveEdit} testID="pins-done" />
          ) : (
            <BigBar
              label={pins.length ? `Continue with ${pins.length}` : 'Continue'}
              fill={INK} ink={CREAM} disabled={!pins.length} onPress={() => setStep('nudge')} testID="pins-continue"
            />
          )}
          {pins.length === 0 && !editing ? (
            <Pressable onPress={() => setStep('nudge')} style={styles.under} accessibilityRole="button" testID="pins-skip">
              <Txt w="semibold" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.underText, styles.link]}>
                Skip for now, picks lean on what’s popular
              </Txt>
            </Pressable>
          ) : (
            <View style={styles.under}>
              <Txt numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.underText, { color: SOFT }]} testID="pins-cheer">
                {pins.length ? cheer(pins.length) : 'With no pins, picks lean on what’s popular'}
              </Txt>
            </View>
          )}
        </View>
      )}

      {step === 'nudge' && (
        <View style={[styles.sheet, { height: NUDGE_SHEET + bottom, backgroundColor: NUDGE }]} testID="nudge-sheet">
          <Txt w="display" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={styles.h1} accessibilityRole="header">
            A nudge before lunch?
          </Txt>
          <NudgeTime reminder={reminder} disabled={busy} onShift={(by) => setReminder((r) => shiftReminder(r, by))} />
          <View style={styles.days}>
            <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.daysText}>
              Monday to Friday
            </Txt>
          </View>
          <BigBar label="Yes, remind me" fill={INK} ink={CREAM} disabled={busy} onPress={() => finish(true)} testID="nudge-yes" />
          <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.allow}>
            Your iPhone will ask you to allow it.
          </Txt>
          <Pressable onPress={() => finish(false)} disabled={busy} style={styles.under} accessibilityRole="button" testID="nudge-no">
            <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.underText, styles.link]}>
              Not now
            </Txt>
          </Pressable>
        </View>
      )}

      {query !== null && (
        <Search
          data={data}
          pins={pins}
          query={query}
          top={insets.top + 8}
          bottom={bottom}
          onQuery={setQuery}
          onClose={() => setQuery(null)}
          onToggle={(id) => {
            // A new pin goes back to the map to be seen; taking one out does not.
            if (!pins.includes(id)) setQuery(null);
            toggle(id);
          }}
          dishes={dishes}
        />
      )}
    </View>
  );
}

const NO_TOWNS: Town[] = [];
const NO_DECK: never[] = [];

function Welcome({ data, width, height, top, bottom, onStart }: { data: PilotData; width: number; height: number; top: number; bottom: number; onStart: () => void }) {
  const size = Math.round(Math.min((width / 390) * 71, height * 0.085));
  const titleTop = top + 14;
  const sheet = 172 + bottom;
  const space = height - sheet - (titleTop + size * 3) - 12;
  const plate = Math.min(width * 0.84, space * 1.08);
  const dishId = useMemo(() => {
    const painted = Object.keys(data.dishes).map(Number).filter((id) => dishCut(id));
    return painted.find((id) => WELCOME.test(data.dishes[id].name)) ?? painted[0] ?? null;
  }, [data]);
  return (
    <>
      <View style={[styles.hello, { top: titleTop }]} pointerEvents="none">
        <Txt w="display" allowFontScaling={false} accessibilityRole="header" testID="welcome-title"
          style={{ fontSize: size, lineHeight: Math.round(size * 1.02), paddingBottom: size * 0.12, letterSpacing: size * -0.04, color: INK }}>
          {'A map of\nwhat you\nlike to eat'}
        </Txt>
      </View>
      <View
        style={{ position: 'absolute', left: (width - plate) / 2, bottom: sheet + (space - plate) / 2, width: plate, height: plate }}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {dishId !== null && <DishCut dishId={dishId} label="" size={plate} shadow="rgba(42,31,23,0.28)" />}
        <Image source={PIN} style={{ position: 'absolute', right: plate * 0.1, top: -plate * 0.02, width: plate * 0.26, height: plate * 0.312 }} />
      </View>
      <View style={[styles.sheet, { paddingBottom: bottom, backgroundColor: REGION_FILL['Curry and comfort'].fill }]}>
        <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.lead}>
          Pin a few dishes you love. Your next lunch is just down the road from them.
        </Txt>
        <BigBar label="Start my map" fill={INK} ink={CREAM} onPress={onStart} testID="welcome-start" />
      </View>
    </>
  );
}

/** Where you are among the area, pinning, the nudge and the first pick. */
function Dots({ at }: { at: number }) {
  return (
    <View style={styles.dots} accessible accessibilityLabel={`Step ${at} of 4`}>
      {[1, 2, 3, 4].map((n) => (
        <React.Fragment key={n}>
          {n > 1 && <View style={[styles.dash, n <= at && styles.dashOn]} />}
          <View style={[styles.dot, n < at && styles.dotPast, n === at && styles.dotOn]} />
        </React.Fragment>
      ))}
    </View>
  );
}

function Stickers({ data, pins, onFind, onToggle }: { data: PilotData; pins: readonly number[]; onFind: () => void; onToggle: (id: number) => void }) {
  const ids = useMemo(() => stickerDishes(data, pins), [data, pins]);
  return (
    <FlatList
      horizontal
      data={ids}
      extraData={pins}
      keyExtractor={String}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={8}
      style={styles.strip}
      contentContainerStyle={styles.stripIn}
      ListHeaderComponent={
        <Pressable onPress={onFind} style={styles.tile} accessibilityRole="button" accessibilityLabel="Find another dish" testID="find-dish">
          <View style={[styles.face, styles.find]}>
            <Magnifier color={INK} size={24} />
          </View>
          <Txt w="bold" numberOfLines={2} allowFontScaling={false} style={styles.name}>Find another dish</Txt>
        </Pressable>
      }
      renderItem={({ item: id }) => {
        const on = pins.includes(id);
        const { name } = data.dishes[id];
        return (
          <Pressable onPress={() => onToggle(id)} style={styles.tile} accessibilityRole="button" accessibilityLabel={name}
            accessibilityState={{ selected: on }} accessibilityHint={on ? 'Takes the pin out' : 'Pins it on your map'} testID={`dish-${id}`}>
            <View style={[styles.face, on && styles.faceOn]}>
              <Image source={dishCut(id) ?? BOWL} style={dishCut(id) ? styles.cut : styles.bowl} />
            </View>
            {on && (
              <View style={styles.badge}>
                <Check color="#ffffff" size={13} weight={2.6} />
              </View>
            )}
            <Txt w={on ? 'bold' : 'semibold'} numberOfLines={2} allowFontScaling={false} style={styles.name}>{name}</Txt>
          </Pressable>
        );
      }}
    />
  );
}

function NudgeTime({ reminder, disabled, onShift }: { reminder: ReminderSettings; disabled: boolean; onShift: (by: number) => void }) {
  const [time, half] = formatReminderTime(reminder).split(' ');
  return (
    <View style={styles.time}>
      <Txt w="display" allowFontScaling={false} style={styles.clock} testID="nudge-time">
        {time}
        <Txt w="display" allowFontScaling={false} style={styles.half}>{` ${half}`}</Txt>
      </Txt>
      <View style={styles.steps}>
        <Pressable onPress={() => onShift(-15)} disabled={disabled} style={styles.step} accessibilityRole="button" accessibilityLabel="15 minutes earlier" testID="nudge-earlier">
          <View style={styles.minus} />
        </Pressable>
        <Pressable onPress={() => onShift(15)} disabled={disabled} style={[styles.step, styles.stepOn]} accessibilityRole="button" accessibilityLabel="15 minutes later" testID="nudge-later">
          <View style={[styles.minus, { backgroundColor: CREAM }]} />
          <View style={[styles.minus, styles.plus]} />
        </Pressable>
      </View>
    </View>
  );
}

/** The time as a sticker on the rim of the last pinned town. */
function TimeSticker({ reminder, town, screen, camera }: { reminder: ReminderSettings; town: Town; screen: Screen; camera: { x: number; y: number; s: number } }) {
  const p = mapToScreen(screen, camera, town);
  const rim = 85 * camera.s;
  const left = Math.min(screen.w - 86, p.x + rim * 0.55);
  return (
    <View style={{ position: 'absolute', left, top: p.y - rim * 0.1 }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Sticker label={formatReminderTime(reminder).split(' ')[0]} color={ORANGE} ink="#ffffff" size={76} fontSize={23} />
    </View>
  );
}

interface SearchProps {
  data: PilotData;
  dishes: PilotData['dishes'];
  pins: readonly number[];
  query: string;
  top: number;
  bottom: number;
  onQuery: (q: string) => void;
  onClose: () => void;
  onToggle: (id: number) => void;
}

/** The field is above the list, so the keyboard can only cover the end of the list, which scrolls. */
function Search({ data, dishes, pins, query, top, bottom, onQuery, onClose, onToggle }: SearchProps) {
  const { area } = usePersonal();
  const face = useFace('semibold');
  const hits = useMemo(() => searchDishes(data, query, [], OFFERED), [data, query]);
  const q = query.trim();
  return (
    <View style={[styles.search, { paddingTop: top }]} accessibilityViewIsModal testID="search">
      <View style={styles.searchRow}>
        <View style={styles.field}>
          <Magnifier color={INK} size={20} />
          <TextInput
            value={query}
            onChangeText={onQuery}
            autoFocus
            autoCorrect={false}
            placeholder="Dish name"
            placeholderTextColor={SOFT}
            style={[styles.input, face]}
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
            clearButtonMode="while-editing"
            returnKeyType="search"
            accessibilityLabel="Find another dish"
            testID="search-input"
          />
        </View>
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" testID="search-done">
          <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.closeText}>Done</Txt>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom + 24 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Txt style={styles.found}>
          {!q ? `Dishes served in ${area.name}` : hits.length === 1 ? '1 match' : hits.length < OFFERED ? `${hits.length} matches` : `The first ${OFFERED} matches`}
        </Txt>
        {hits.map((id) => {
          const on = pins.includes(id);
          return (
            <Pressable key={id} onPress={() => onToggle(id)} style={styles.hit} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={`${on ? 'Unpin' : 'Pin'} ${dishes[id].name}, ${dishes[id].country}`} testID={`hit-${id}`}>
              <DishCut dishId={id} label={dishes[id].name} size={48} shadow="#e2d3bd" />
              <View style={styles.fill}>
                <Txt w="bold" numberOfLines={2} style={styles.hitName}>{dishes[id].name}</Txt>
                <Txt style={styles.hitCountry}>{dishes[id].country}</Txt>
              </View>
              <View style={[styles.mark, on && { backgroundColor: ORANGE }]}>
                {on ? (
                  <Check color="#ffffff" size={18} />
                ) : (
                  <>
                    <View style={styles.minus} />
                    <View style={[styles.minus, styles.plus, { backgroundColor: INK }]} />
                  </>
                )}
              </View>
            </Pressable>
          );
        })}
        {hits.length === 0 && (
          <>
            <Txt w="display" style={styles.none}>{`No “${q}” around here yet`}</Txt>
            <Txt style={styles.noneText}>
              Check the spelling, or pin something close. Nosh works from how a dish eats, so a cousin helps just as much.
            </Txt>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  paper: { backgroundColor: REGION_FILL['Char and grill'].pale },
  hello: { position: 'absolute', left: 22, right: 0 },
  lead: { fontSize: 18, lineHeight: 24, color: INK, marginHorizontal: 4, marginTop: 4, marginBottom: 14 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 16, paddingHorizontal: SIDE },
  h1: { fontSize: 29, lineHeight: 35, letterSpacing: -1, color: INK },
  top: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  progress: { height: 50, borderRadius: 25, backgroundColor: CREAM, borderWidth: 1.5, borderColor: INK, flexDirection: 'row', alignItems: 'center', paddingRight: 22 },
  back: { width: 50, height: 47, alignItems: 'center', justifyContent: 'center' },
  topTitle: { fontSize: 18, color: INK },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 15, height: 15, borderRadius: 7.5, borderWidth: 3, borderColor: SOFT, backgroundColor: CREAM },
  dotPast: { backgroundColor: INK, borderColor: INK },
  dotOn: { backgroundColor: ORANGE, borderColor: ORANGE },
  dash: { width: 22, height: 4, borderRadius: 2, backgroundColor: RULE },
  dashOn: { backgroundColor: ORANGE },
  strip: { flexGrow: 0, height: 112, marginHorizontal: -SIDE, marginTop: 6 },
  stripIn: { paddingHorizontal: SIDE - 6 },
  tile: { width: TILE, height: 108, alignItems: 'center', paddingTop: 4 },
  face: { width: 64, height: 64, borderRadius: 32, borderWidth: 3, borderColor: RULE, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  faceOn: { borderColor: ORANGE },
  find: { backgroundColor: '#f1e6d4', borderColor: '#f1e6d4' },
  cut: { width: 56, height: 56 },
  bowl: { width: 44, height: 44 },
  badge: {
    position: 'absolute', right: 5, top: 2, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#ffffff',
    backgroundColor: ORANGE, alignItems: 'center', justifyContent: 'center',
  },
  name: { fontSize: 12.5, lineHeight: 15, color: INK, textAlign: 'center', marginTop: 4, width: TILE - 6 },
  under: { height: 44, alignItems: 'center', justifyContent: 'center' },
  underText: { fontSize: 15, color: INK },
  link: { textDecorationLine: 'underline' },
  time: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  clock: { fontSize: 54, lineHeight: 60, letterSpacing: -2, color: INK },
  half: { fontSize: 23, letterSpacing: 0 },
  steps: { flexDirection: 'row', gap: 8 },
  step: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: INK, alignItems: 'center', justifyContent: 'center' },
  stepOn: { backgroundColor: INK },
  minus: { position: 'absolute', width: 16, height: 2.6, borderRadius: 1.3, backgroundColor: INK },
  plus: { transform: [{ rotate: '90deg' }], backgroundColor: CREAM },
  days: { alignSelf: 'flex-start', height: 38, borderRadius: 19, borderWidth: 1.5, borderColor: INK, paddingHorizontal: 16, justifyContent: 'center', marginTop: 4, marginBottom: 12 },
  daysText: { fontSize: 15, color: INK },
  allow: { fontSize: 14, lineHeight: 18, textAlign: 'center', color: '#5d4c3d', marginTop: 8 },
  search: { ...StyleSheet.absoluteFill, backgroundColor: SHEET, paddingHorizontal: SIDE },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  field: { flex: 1, height: 50, borderRadius: 25, backgroundColor: '#f1e6d4', flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 15 },
  input: { flex: 1, height: 50, fontSize: 17, color: INK },
  close: { height: 48, paddingLeft: 12, paddingRight: 4, justifyContent: 'center' },
  closeText: { fontSize: 16, color: INK },
  found: { fontSize: 14, lineHeight: 20, color: SOFT, marginTop: 10, marginBottom: 4 },
  hit: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 13, borderBottomWidth: 1, borderBottomColor: RULE },
  hitName: { fontSize: 16.5, lineHeight: 21, color: INK },
  hitCountry: { fontSize: 14, lineHeight: 18, color: SOFT },
  mark: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#f1e6d4', alignItems: 'center', justifyContent: 'center' },
  none: { fontSize: 25, lineHeight: 29, letterSpacing: -0.5, color: INK, marginTop: 10 },
  noneText: { fontSize: 16, lineHeight: 22, color: SOFT, marginTop: 8 },
});
