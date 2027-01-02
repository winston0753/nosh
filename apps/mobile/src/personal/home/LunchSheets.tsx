/** The after-lunch questions and the payoff, as they look.  `useAfterLunch` knows what they do. */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { Payoff } from '../afterLunch/logic';
import { flagEmoji } from '../countries';
import type { MealSession } from '../events';
import { midSentence, TRACKING } from '../taste/copy';
import { INK, MAX_TEXT_SCALE, ORANGE, REGION_FILL, SHEET, SOFT, type RegionKey } from '../taste/theme';
import Txt, { useFace } from '../taste/Txt';
import type { PilotData } from '../types';
import BigBar from './BigBar';
import DishCut from './DishCut';
import { Check, Chevron } from './icons';
import KeptNote from './KeptNote';
import PillButton from './PillButton';
import Sticker from './Sticker';
import { Title } from './TodaySheet';
import type { AfterLunch } from './useAfterLunch';

/** The big words over the painting; drawn by the home screen, which leaves room for them. */
export const QUESTIONS = { ate: 'Did you\neat it?', enjoy: 'Did you\nenjoy it?', didnt: 'No\nworries.' } as const;

interface AskProps {
  lunch: AfterLunch;
  session: MealSession;
  look: RegionKey;
  width: number;
  day: string;
  nextLine: string;
}

export function AskSheet({ lunch, session, look, width, day, nextLine }: AskProps) {
  const { go, confirm } = session;
  if (!go) return null;
  const dish = confirm?.dishName ?? go.dishName;
  const where = (
    <Txt numberOfLines={2} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.line, { color: look.soft }]} testID="ask-what">
      <Txt w="bold" style={{ color: look.ink }}>{`${dish}, ${/^(Today|Yesterday|Tomorrow)$/.test(day) ? day.toLowerCase() : day}`}</Txt>
      {` at ${go.restaurant}`}
    </Txt>
  );
  if (lunch.step === 'didnt') {
    return (
      <View style={styles.box}>
        <Title name={`Nothing counts against ${midSentence(go.dishName)}.`} look={look} width={Math.min(width, 260)} />
        <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.line, { color: look.soft }]}>
          {nextLine}
        </Txt>
        <KeptNote session={session} look={look} />
        <View style={styles.pair}>
          <PillButton label="Back to Today" fill={look.bar} ink={look.onBar} size={18} style={styles.half} onPress={lunch.toToday} testID="to-today" />
          <PillButton label="See the map" ink={look.ink} size={16} style={styles.half} onPress={lunch.toMap} testID="to-map" />
        </View>
      </View>
    );
  }
  if (lunch.step === 'enjoy') {
    return (
      <View style={styles.box}>
        {where}
        {/* Above the buttons: the sheet stands on the bottom edge, so they stay where they are when this comes or goes. */}
        <KeptNote session={session} look={look} />
        <View style={styles.stickers}>
          <Pressable onPress={() => lunch.enjoy(true)} disabled={lunch.busy} style={styles.big} accessibilityRole="button" accessibilityLabel="Yes, I enjoyed it" testID="enjoy-yes">
            <Sticker label="Yes!" color={ORANGE} ink="#ffffff" size={128} fontSize={36} turn={-8} />
          </Pressable>
          <Pressable onPress={() => lunch.enjoy(false)} disabled={lunch.busy} style={styles.big} accessibilityRole="button" accessibilityLabel="Not for me" testID="enjoy-no">
            <Sticker label={'Not\nfor me'} color={INK} ink={SHEET} size={112} fontSize={22} turn={6} />
          </Pressable>
          <Pressable onPress={() => lunch.enjoy(null)} disabled={lunch.busy} style={styles.skip} accessibilityRole="button" accessibilityLabel="Skip this question" testID="enjoy-skip">
            <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.skipText, { color: look.ink }]}>
              Skip
            </Txt>
          </Pressable>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.box}>
      {where}
      <BigBar label="Yes, I ate it" fill={look.bar} ink={look.onBar} dishId={go.dishId} disabled={lunch.busy} onPress={lunch.ate}
        icon={<View style={styles.tick}><Check color={look.onBar} size={24} /></View>} testID="ate-pick" />
      <View style={styles.pair}>
        <PillButton label="I ate something else" ink={look.ink} height={52} size={15.5} style={styles.wide} disabled={lunch.busy} onPress={lunch.chooseOther} testID="ate-other" />
        <PillButton label="I didn’t go" ink={look.ink} height={52} size={15.5} style={styles.half} disabled={lunch.busy} onPress={lunch.didntGo} testID="didnt-go" />
      </View>
    </View>
  );
}

/**
 * "What did you eat?", over the whole screen.  The field is above the list, so the
 * keyboard can only ever cover the end of the list, which scrolls.
 */
export function OtherPanel({ data, lunch, restaurant, top, bottom }: { data: PilotData; lunch: AfterLunch; restaurant: string; top: number; bottom: number }) {
  const face = useFace('semibold');
  return (
    <View style={[styles.panel, { paddingTop: top }]} accessibilityViewIsModal testID="other-panel">
      <View style={styles.panelHead}>
        <Pressable onPress={lunch.backToAsk} style={styles.back} accessibilityRole="button" accessibilityLabel="Back" testID="other-back">
          <Chevron way="left" color={INK} size={12} weight={3} />
        </Pressable>
        <Txt w="display" numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={styles.panelTitle} accessibilityRole="header">
          What did you eat?
        </Txt>
      </View>
      <View style={styles.typeRow}>
        <TextInput
          value={lunch.typed}
          onChangeText={lunch.type}
          placeholder="Type the dish"
          placeholderTextColor={SOFT}
          style={[styles.input, face]}
          returnKeyType="done"
          maxFontSizeMultiplier={MAX_TEXT_SCALE}
          onSubmitEditing={lunch.saveTyped}
          accessibilityLabel="Type the dish"
          testID="other-type"
        />
        <PillButton label="That’s it" fill={INK} ink={SHEET} height={52} size={18} disabled={lunch.busy || !lunch.typed.trim()} onPress={lunch.saveTyped} testID="other-save" />
      </View>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={{ paddingBottom: bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {lunch.others.length > 0 && (
          <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.also}>
            Also at <Txt w="bold" style={{ color: INK }}>{restaurant}</Txt>
          </Txt>
        )}
        {lunch.others.map((id) => (
          <Pressable key={id} onPress={() => lunch.ateOther(id)} disabled={lunch.busy} style={styles.dish} accessibilityRole="button" testID={`other-${id}`}>
            <DishCut dishId={id} label={data.dishes[id].name} size={48} shadow="#e2d3bd" />
            <Txt w="bold" numberOfLines={2} style={styles.dishName}>
              {data.dishes[id].name}
            </Txt>
            <Chevron way="right" color={SOFT} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

interface PayoffProps {
  result: Payoff;
  look: RegionKey;
  width: number;
  nextLine: string;
  /** The town is on the right half of the map, so the sticker goes left. */
  stickerLeft: boolean;
  /** For an earlier lunch, today's pick is what comes next. */
  mainLabel: string;
  lunch: AfterLunch;
}

export function PayoffSheet({ result, look, width, nextLine, stickerLeft, mainLabel, lunch }: PayoffProps) {
  const { road } = result;
  const flag = result.newCountry ? flagEmoji(result.newCountry) : null;
  const size = Math.min(54, width / 6.4);
  return (
    <View style={styles.box}>
      {result.town && (
        <View style={[styles.town, stickerLeft ? styles.townLeft : styles.townRight]} pointerEvents="none" testID="town-sticker">
          <Sticker label={`${result.town}\ntown`} color={look.sticker} ink={look.onSticker} size={96} fontSize={27} turn={9} />
        </View>
      )}
      <View>
        <Txt w="display" allowFontScaling={false} numberOfLines={1} accessibilityRole="header" testID="payoff-title"
          style={{ fontSize: size, lineHeight: Math.round(size * 1.1), letterSpacing: size * TRACKING, color: look.ink }}>
          {result.title}
        </Txt>
        <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.line, { color: look.soft }]} testID="payoff-sub">
          {result.sub}
        </Txt>
      </View>
      {!lunch.partial && (
        <View style={styles.pair}>
          <Count n={result.dishes} label={result.dishes === 1 ? 'dish\ntried' : 'dishes\ntried'} color={REGION_FILL['Curry and comfort'].fill} testID="payoff-dishes" />
          {result.countries > 0 && (
            <Count n={result.countries} label={`${result.countries === 1 ? 'country' : 'countries'}${result.newCountry ? `\n${flag ? `${flag} ` : ''}new` : ''}`}
              color={REGION_FILL.Broth.fill} testID="payoff-countries" />
          )}
        </View>
      )}
      {result.love && (
        <View style={styles.fact}>
          <View style={styles.pinDot} />
          <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.factText, { color: look.ink }]}>
            {result.love}
          </Txt>
        </View>
      )}
      {road && (
        <View style={styles.fact}>
          <View style={styles.roadDots}>
            {[0, 1, 2].map((i) => <View key={i} style={styles.roadDot} />)}
          </View>
          <Txt numberOfLines={2} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.factText, { color: look.ink }]} testID="payoff-road">
            {road.before}
            <Txt w="bold">{road.dish}</Txt>
            {road.after}
          </Txt>
        </View>
      )}
      <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.line, { color: look.soft }]} testID="payoff-next">
        {nextLine}
      </Txt>
      <KeptNote session={lunch.session} look={look} />
      <View style={styles.pair}>
        <PillButton label={mainLabel} fill={look.bar} ink={look.onBar} height={54} size={18} style={styles.half} onPress={lunch.toToday} testID="to-today" />
        <PillButton label="See the map" ink={look.ink} height={54} size={16} style={styles.half} onPress={lunch.toMap} testID="to-map" />
      </View>
    </View>
  );
}

function Count({ n, label, color, testID }: { n: number; label: string; color: string; testID: string }) {
  return (
    <View style={[styles.count, { backgroundColor: color }]} accessible accessibilityLabel={`${n} ${label.replace('\n', ' ')}`} testID={testID}>
      <Txt w="display" allowFontScaling={false} style={styles.number}>{n}</Txt>
      <Txt w="bold" allowFontScaling={false} style={styles.countLabel}>{label}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  box: { gap: 10 },
  line: { fontSize: 15.5, lineHeight: 21 },
  pair: { flexDirection: 'row', gap: 8 },
  half: { flex: 1, paddingHorizontal: 8 },
  wide: { flex: 1.4, paddingHorizontal: 8 },
  tick: { width: 50, alignItems: 'center' },
  stickers: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  big: { padding: 4 },
  skip: { minHeight: 52, minWidth: 60, alignItems: 'center', justifyContent: 'center' },
  skipText: { fontSize: 16, textDecorationLine: 'underline' },
  panel: { ...StyleSheet.absoluteFill, backgroundColor: SHEET, paddingHorizontal: 20 },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: -12 },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  panelTitle: { flex: 1, fontSize: 32, lineHeight: 38, letterSpacing: -1, color: INK },
  typeRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  input: {
    flex: 1, height: 52, borderRadius: 26, borderWidth: 2, borderColor: INK, paddingHorizontal: 18, fontSize: 16, color: INK,
    backgroundColor: '#ffffff',
  },
  also: { fontSize: 15.5, lineHeight: 21, color: SOFT, marginTop: 18, marginBottom: 4 },
  dish: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: '#ece0ce' },
  dishName: { flex: 1, fontSize: 16.5, lineHeight: 21, color: INK },
  town: { position: 'absolute', top: -92 },
  townLeft: { left: -6 },
  townRight: { right: -6 },
  count: { flex: 1, height: 66, borderRadius: 20, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  number: { fontSize: 40, lineHeight: 46, letterSpacing: -1, color: INK },
  countLabel: { fontSize: 14, lineHeight: 17, color: INK },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  factText: { flex: 1, fontSize: 16, lineHeight: 21 },
  pinDot: { width: 14, height: 14, borderRadius: 7, borderBottomRightRadius: 1, backgroundColor: ORANGE, transform: [{ rotate: '45deg' }], marginHorizontal: 5 },
  roadDots: { width: 24, flexDirection: 'row', justifyContent: 'space-between' },
  roadDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: ORANGE },
});
