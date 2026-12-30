/** The words and buttons of Today's sheet, for each state Today can be in. */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Gesture } from 'react-native-gesture-handler';
import { walkLabel } from '../area/nearby';
import { countryAdjective, flagEmoji } from '../countries';
import { formatMinutes, formatPrice } from '../data';
import { journal, type NoshEvent } from '../events';
import { HOLIDAY_NOTE, holidayOn } from '../holidays';
import type { LunchWindow } from '../mealWindow';
import type { Candidate } from '../rank';
import { pickCaption, pickClue, titleSize, TRACKING } from '../taste/copy';
import { useAccount } from '../source';
import { INK, MAX_TEXT_SCALE, ORANGE, SHEET, type RegionKey } from '../taste/theme';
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
  /** The swipe of the layer this sheet is in; the slide bar goes before it. */
  swipe: ReturnType<typeof Gesture.Pan>;
  onGo: () => void;
  onInfo: (pick: Candidate) => void;
  onTime: () => void;
  /** Straight from onboarding: the caption already says which pinned dish the pick eats like. */
  firstPick: boolean;
  /** When the next pick comes, once this lunch is logged. */
  nextLine: string;
  /** Opens the after-lunch questions. */
  onBack: () => void;
}

/** When the restaurant's current opening ends, or null if the hours do not say. */
export function closesAt(c: Candidate, lunch: LunchWindow, minute: number): number | null {
  if (c.closes !== undefined) return c.closes;
  return c.restaurant.hours[lunch.day]?.find(([from, to]) => minute >= from && minute < to)?.[1] ?? null;
}

/** "3:00" beside a lunch time that already says PM. */
const short = (m: number) => formatMinutes(m).replace(/ [AP]M$/, '');
/** Lines may break only between two facts, not inside one. */
const unbroken = (fact: string) => fact.replace(/ /g, '\u00a0');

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
  const room = width - 2 * SIDE;
  const lunches = journal(events).length;
  const closes = closesAt(pick, lunch, today.minute);
  const walk = walkLabel(pick.km);
  // With an account, the server has its own rule for holidays.
  const holiday = useAccount() === null && holidayOn(lunch.date) !== null;
  const facts = [formatPrice(pick.offer.price), closes === null ? null : `till ${short(closes)}`, walk].filter((f) => f !== null);
  return (
    <>
      <View style={styles.words}>
        <Title name={pick.dish.name} country={pick.dish.country} look={look} width={room} />
        <Txt numberOfLines={3} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.caption, { color: look.soft }]} testID="caption">
          {pickCaption(data, pick, today.taste.liked, p.firstPick ? 1 : lunches)}
        </Txt>
        <View style={styles.facts}>
          <Pressable
            onPress={() => onInfo(pick)}
            style={styles.place}
            accessibilityRole="button"
            accessibilityLabel={`${pick.restaurant.name}. ${facts.join(' · ')}`}
            accessibilityHint="Shows the address, hours and menu wording"
            testID="pick-info"
          >
            <Txt w="bold" numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.fact, { color: look.ink }]}>
              {pick.restaurant.name}
            </Txt>
            {facts.length > 0 && (
              // Beside the time there is not always room for the walk: then it goes on the next line, never cut off.
              <Txt numberOfLines={walk ? undefined : 1} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={[styles.fact, { color: look.ink }]}>
                {walk ? facts.map(unbroken).join('\u00a0· ') : facts.join(' · ')}
              </Txt>
            )}
          </Pressable>
          {today.canChangeTime && <TimeChip today={today} lunch={lunch} look={look} onPress={onTime} />}
        </View>
        {holiday && (
          <View style={styles.note}>
            <Txt w="semibold" maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.noteText} testID="holiday-note">
              {HOLIDAY_NOTE}
            </Txt>
          </View>
        )}
      </View>
      <SlideToGo swipe={swipe} width={room} look={look} dishId={pick.dishId} restaurant={pick.restaurant.name} disabled={today.busy} onGo={onGo} />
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
  const { data, today, lunch, look, width, onTime, nextLine, onBack } = props;
  const { view, busy, session } = today;
  const going = { session, isToday: lunch.isToday, look, width: width - 2 * SIDE, busy, nextLine, run: today.run, onBack };
  switch (view.kind) {
    case 'waiting':
      return <Message title="One moment" body={view.words ?? 'Finding what’s near you.'} look={look} width={width} />;
    case 'pick':
      return <Pick {...props} pick={view.pick} />;
    case 'leaving': {
      const { dish, restaurant, offer } = view.pick;
      return (
        <GoingPanel
          {...going}
          plan={{
            dishName: dish.name, restaurant: restaurant.name, address: restaurant.address, website: restaurant.website,
            price: offer.price, minute: today.minute,
          }}
          undo={{ left: view.undoLeft, saving: view.committing, onUndo: today.undoGo }}
        />
      );
    }
    case 'going':
      return <GoingPanel {...going} plan={view.go} />;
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
    case 'message':
      return (
        <Message title={view.title} body={view.body} look={look} width={width}>
          {view.actions.map(({ label, onPress, testID }, i) => (
            <PillButton key={testID} label={label} {...(i === 0 && { fill: look.bar })} ink={i === 0 ? look.onBar : look.ink} onPress={onPress} disabled={busy} testID={testID} />
          ))}
        </Message>
      );
    case 'closed':
      return (
        <Message
          title={view.limits ? 'Nothing fits today' : 'Nothing open'}
          body={view.limits
            ? `Places are open at ${formatMinutes(view.at)}, but no dish ${view.hasPasses ? 'you haven’t passed ' : ''}fits your limits: ${view.limits}. Nosh keeps to them. You can change them under You.`
            : `No restaurant in this area is open for lunch at ${formatMinutes(view.at)} on this day, or you’ve passed on every dish.${view.canTryLater ? ' Try another time.' : ''}`}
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
  note: { alignSelf: 'flex-start', borderRadius: 16, borderWidth: 2, borderColor: ORANGE, backgroundColor: SHEET, paddingHorizontal: 12, paddingVertical: 5 },
  noteText: { fontSize: 14, lineHeight: 18, color: INK },
  start: { alignItems: 'flex-start' },
  message: { gap: 10 },
});
