/** The words and buttons of Today's sheet, for each state Today can be in. */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, type Gesture } from 'react-native-gesture-handler';
import { countryAdjective, flagEmoji } from '../countries';
import { formatMinutes, formatPrice } from '../data';
import { journal, type NoshEvent } from '../events';
import type { LunchWindow } from '../mealWindow';
import type { Candidate } from '../rank';
import { pickCaption, pickClue, titleSize, TRACKING } from '../taste/copy';
import { MAX_TEXT_SCALE, type RegionKey } from '../taste/theme';
import Txt from '../taste/Txt';
import type { PilotData } from '../types';
import type { Today } from '../useToday';
import GoingPanel from './GoingPanel';
import { Chevron } from './icons';
import PillButton from './PillButton';
import SlideToGo from './SlideToGo';

export const SIDE = 20;

interface Props {
  data: PilotData;
  today: Today;
  lunch: LunchWindow;
  events: readonly NoshEvent[];
  look: RegionKey;
  width: number;
  /** Swipes that start on the words; the slide bar has its own. */
  swipe: ReturnType<typeof Gesture.Pan>;
  onGo: () => void;
  onInfo: (pick: Candidate) => void;
  onTime: () => void;
}

/** When the restaurant's current opening ends, or null if the hours do not say. */
export function closesAt(c: Candidate, lunch: LunchWindow, minute: number): number | null {
  return c.restaurant.hours[lunch.day]?.find(([from, to]) => minute >= from && minute < to)?.[1] ?? null;
}

/** "3:00" beside a lunch time that already says PM. */
const short = (m: number) => formatMinutes(m).replace(/ [AP]M$/, '');

export function Title({ name, country, look, width }: { name: string; country?: string; look: RegionKey; width: number }) {
  const flag = country ? flagEmoji(country) : null;
  const { size } = titleSize(name, width, flag ? 0.95 : 0);
  return (
    <Txt
      w="display"
      allowFontScaling={false}
      style={{ fontSize: size, lineHeight: Math.round(size * 1.08), letterSpacing: size * TRACKING, color: look.ink }}
      accessibilityRole="header"
      accessibilityLabel={country ? `${name}, ${countryAdjective(country) ?? country}` : name}
      testID="title"
    >
      {name}
      {flag && <Txt allowFontScaling={false} style={{ fontSize: Math.round(size * 0.52), letterSpacing: 0 }}>{`\u00a0${flag}`}</Txt>}
    </Txt>
  );
}

/** Today or tomorrow, and the time: a button while it can still be changed. */
function TimeChip({ today, lunch, look, onPress }: { today: Today; lunch: LunchWindow; look: RegionKey; onPress: () => void }) {
  const label = `${lunch.isToday ? 'Today' : 'Tomorrow'}, ${formatMinutes(today.minute)}`;
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, { borderColor: look.ink }]}
      accessibilityRole="button"
      accessibilityLabel={`Lunch ${label}`}
      accessibilityHint="Changes the lunch time"
      testID="lunch-time"
    >
      <Txt w="bold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.chipText, { color: look.ink }]}>
        {label}
      </Txt>
      <Chevron way="down" color={look.ink} size={7} weight={2} />
    </Pressable>
  );
}

function Pick(p: Props & { pick: Candidate }) {
  const { data, today, lunch, events, look, width, swipe, pick, onGo, onInfo, onTime } = p;
  const { view } = today;
  const room = width - 2 * SIDE;
  const lunches = journal(events).length;
  const closes = closesAt(pick, lunch, today.minute);
  const facts = [formatPrice(pick.offer.price), closes === null ? null : `till ${short(closes)}`].filter(Boolean).join(' · ');
  return (
    <>
      <GestureDetector gesture={swipe}>
        <View collapsable={false} style={styles.words}>
          <Title name={pick.dish.name} country={pick.dish.country} look={look} width={room} />
          <Txt numberOfLines={3} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.caption, { color: look.soft }]} testID="caption">
            {pickCaption(data, pick, today.taste.liked, lunches)}
          </Txt>
          <View style={styles.facts}>
            <Pressable
              onPress={() => onInfo(pick)}
              style={styles.place}
              accessibilityRole="button"
              accessibilityLabel={`${pick.restaurant.name}. ${facts}`}
              accessibilityHint="Shows the address, hours and menu wording"
              testID="pick-info"
            >
              <Txt w="bold" numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.fact, { color: look.ink }]}>
                {pick.restaurant.name}
              </Txt>
              {facts !== '' && (
                <Txt numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.fact, { color: look.ink }]}>
                  {facts}
                </Txt>
              )}
            </Pressable>
            {today.canChangeTime && <TimeChip today={today} lunch={lunch} look={look} onPress={onTime} />}
          </View>
        </View>
      </GestureDetector>
      {view.kind === 'leaving' ? (
        <View style={styles.leaving}>
          <View style={[styles.onWay, { backgroundColor: look.bar }]}>
            <Txt w="display" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.onWayText, { color: look.onBar }]}>
              {view.committing ? 'Saving…' : lunch.isToday ? 'Lunch is on' : 'Tomorrow it is'}
            </Txt>
          </View>
          {!view.committing && (
            <PillButton label={`Undo · ${view.undoLeft}s`} ink={look.ink} height={70} size={16} onPress={today.undoGo} testID="undo-go" />
          )}
        </View>
      ) : (
        <SlideToGo width={room} look={look} dishId={pick.dishId} restaurant={pick.restaurant.name} disabled={today.busy} onGo={onGo} />
      )}
    </>
  );
}

function Message({ title, body, look, width, children }: { title: string; body: string; look: RegionKey; width: number; children?: React.ReactNode }) {
  return (
    <View style={styles.message}>
      <Title name={title} look={look} width={width - 2 * SIDE} />
      <Txt maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.caption, { color: look.soft }]}>
        {body}
      </Txt>
      {children}
    </View>
  );
}

export default function TodaySheet(props: Props) {
  const { data, today, lunch, look, width, onTime } = props;
  const { view, busy, session } = today;
  switch (view.kind) {
    case 'pick':
    case 'leaving':
      return <Pick {...props} pick={view.pick} />;
    case 'going':
      return <GoingPanel data={data} go={view.go} session={session} isToday={lunch.isToday} look={look} width={width - 2 * SIDE} busy={busy} run={today.run} />;
    case 'facedown':
      return (
        <Message title="Your pick is ready" body={pickClue(data, view.pick, today.taste.liked)} look={look} width={width}>
          <PillButton label="Turn it over" fill={look.bar} ink={look.onBar} height={70} size={26} onPress={today.turnOver} testID="turn-over" />
        </Message>
      );
    case 'skipped':
      return (
        <Message
          title="Lunch skipped"
          body="Nosh won’t suggest anything else for this lunch. Nothing is held against these dishes."
          look={look}
          width={width}
        >
          <PillButton label="Undo" ink={look.ink} onPress={today.undoNotToday} disabled={busy} testID="undo-not-today" />
        </Message>
      );
    case 'third':
      return (
        <Message
          title="That’s today’s three"
          body="Skipping a pick doesn’t count against it. Go through them again, or sit this lunch out."
          look={look}
          width={width}
        >
          <PillButton label="See the three again" fill={look.bar} ink={look.onBar} onPress={today.seeAgain} disabled={busy} testID="see-again" />
          <PillButton label="Not today" ink={look.ink} height={48} size={16} onPress={today.notToday} disabled={busy} testID="deck-not-today" />
        </Message>
      );
    case 'closed':
      return (
        <Message
          title="Nothing open"
          body={`No restaurant here is open for lunch at ${formatMinutes(view.at)} on this day, or you’ve passed on every dish.${view.canTryLater ? ' Try another time.' : ''}`}
          look={look}
          width={width}
        >
          <View style={styles.start}>
            <TimeChip today={today} lunch={lunch} look={look} onPress={onTime} />
          </View>
          {view.hasPasses && (
            <PillButton label="Show passed dishes again" ink={look.ink} onPress={today.seeAgain} disabled={busy} testID="reset-passes" />
          )}
        </Message>
      );
  }
}

const styles = StyleSheet.create({
  words: { gap: 6, paddingBottom: 10 },
  caption: { fontSize: 16, lineHeight: 21 },
  facts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  place: { flexShrink: 1, minHeight: 44, justifyContent: 'center' },
  fact: { fontSize: 15, lineHeight: 20 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, borderRadius: 20, borderWidth: 1.5, paddingHorizontal: 12 },
  chipText: { fontSize: 13.5 },
  start: { alignItems: 'flex-start' },
  leaving: { flexDirection: 'row', gap: 8 },
  onWay: { flex: 1, height: 70, borderRadius: 35, justifyContent: 'center', paddingHorizontal: 22 },
  onWayText: { fontSize: 23, letterSpacing: -0.5 },
  message: { gap: 10 },
});
