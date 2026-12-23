/**
 * Today: one dish at one restaurant for the current (or next) lunch, as a
 * ticket on a navy ground that fits the screen without scrolling.
 *
 * - Up to three picks per lunch: swipe the ticket left (or press Another) for
 *   the next; after the third pass an end card offers them again or Not today.
 *   Another and Not today are not dislikes.
 * - Tear off the red stub (pull down or tap) to Go.  Go is recorded only after
 *   a five-second Undo; once recorded it is final for the window (D037), and
 *   the ticket asks "Dine in, takeout or delivery?" (D050) and offers the
 *   after-meal check.
 * - Optionally the pick starts face down at lunch until it is turned over.
 */

import { Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ActionRow from '../../src/personal/components/ActionRow';
import DeckEnd from '../../src/personal/components/DeckEnd';
import GoTicket from '../../src/personal/components/GoTicket';
import PendingBanner from '../../src/personal/components/PendingBanner';
import PickInfoSheet from '../../src/personal/components/PickInfoSheet';
import RevealCard, { FlipIn } from '../../src/personal/components/RevealCard';
import StateCard from '../../src/personal/components/StateCard';
import Ticket, { type TicketHandle } from '../../src/personal/components/Ticket';
import TopBar from '../../src/personal/components/TopBar';
import { formatMinutes } from '../../src/personal/data';
import {
  announcedFirst,
  DECK_SIZE,
  deckPosition,
  hasResponse,
  passesSinceReset,
  revealDateLabel,
  shouldReveal,
  UNDO_SECONDS,
  undoSecondsLeft,
} from '../../src/personal/deck';
import { eventIds, pendingConfirmations, sessionFor, tasteInputs } from '../../src/personal/events';
import { LUNCH_LAST_SLOT } from '../../src/personal/mealWindow';
import { usePersonal } from '../../src/personal/PersonalProvider';
import { candidateKey, rankLunch, type Candidate } from '../../src/personal/rank';
import { openPicks, recentDishes } from '../../src/personal/recent';
import { T } from '../../src/personal/theme';
import { useReduceMotion } from '../../src/personal/useReduceMotion';

type Toggle = 'not_today' | 'undo_not_today' | 'reset_passes';

/** A torn stub waiting out the undo; Go is not recorded yet. */
interface Tear {
  windowKey: string;
  candidate: Candidate;
  minute: number;
  startedAt: number;
  /** The undo ran out and Go is being saved: Undo is no longer offered. */
  committing?: boolean;
}

/** Records that a pick's ticket is on screen: it stays put for this lunch and rests at later ones.  Draws nothing. */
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

export default function TodayScreen() {
  const { data, settings, events, lunch, announced, shown, append, updateSettings } = usePersonal();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  // The lunch time is set once per window, so the pick does not drift with the
  // clock before lunch.  Once that time has passed it follows the clock, so an
  // app left open since the morning never offers a place that has closed.
  const [chosen, setChosen] = useState({ key: lunch.key, minute: lunch.defaultMinute });
  if (chosen.key !== lunch.key) setChosen({ key: lunch.key, minute: lunch.defaultMinute });
  const minute = Math.max(chosen.key === lunch.key ? chosen.minute : lunch.defaultMinute, lunch.earliestMinute);
  const arrival = Math.max(minute, lunch.nowMinute);
  const [busy, setBusy] = useState(false);
  const [tear, setTear] = useState<Tear | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [info, setInfo] = useState<Candidate | null>(null);
  const [revealedHere, setRevealedHere] = useState<string | null>(null);
  const ticketRef = useRef<TicketHandle>(null);

  const wk = lunch.key;
  const session = useMemo(() => sessionFor(events, wk), [events, wk]);
  const taste = useMemo(() => tasteInputs(settings.seeds, events), [settings.seeds, events]);
  const recent = useMemo(() => recentDishes(wk, { shown, announced, events }), [wk, shown, announced, events]);
  const ranked = useMemo(
    () =>
      data.ok
        ? rankLunch(data.data, {
            day: lunch.day,
            minute: arrival,
            liked: taste.liked,
            tried: taste.tried,
            recent,
            skip: session.skip,
            penalties: session.penalties,
          })
        : null,
    [data, lunch.day, arrival, taste, recent, session.skip, session.penalties],
  );
  // Lead with the pick already shown for this lunch, so it does not change
  // under the user; else the one the lunch reminder named, if still a candidate.
  const candidates = useMemo(() => {
    if (!ranked) return [];
    const keys = new Set(ranked.candidates.map((c) => candidateKey(c.dishId, c.restaurant.name)));
    const lead = openPicks(shown, wk, session.skip).find((k) => keys.has(k)) ?? announced[wk];
    return announcedFirst(ranked.candidates, lead);
  }, [ranked, shown, announced, wk, session.skip]);
  const pending = useMemo(() => pendingConfirmations(events, wk)[0] ?? null, [events, wk]);

  const run = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        await fn();
        return true;
      } catch {
        Alert.alert('Could not save', 'Nothing was lost. Please try again.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  // Go after the undo runs out.  It does not go through `run`: its busy guard
  // could drop the Go silently.  The event store serialises writes, so it is
  // safe to save even if another save is still finishing.  A failure is shown
  // and the stub comes back.
  const recordGo = useCallback(
    async (t: Tear) => {
      setTear((cur) => (cur && cur.startedAt === t.startedAt ? { ...cur, committing: true } : cur));
      setBusy(true);
      try {
        await append({
          id: eventIds.go(t.windowKey),
          type: 'response',
          windowKey: t.windowKey,
          action: 'go',
          dishId: t.candidate.dishId,
          restaurant: t.candidate.restaurant.name,
          pick: {
            dishId: t.candidate.dishId,
            dishName: t.candidate.dish.name,
            restaurant: t.candidate.restaurant.name,
            address: t.candidate.restaurant.address,
            website: t.candidate.restaurant.website,
            price: t.candidate.offer.price,
            why: t.candidate.why,
            isNew: t.candidate.isNew,
            minute: t.minute,
          },
        });
      } catch {
        Alert.alert('Could not save', 'Lunch was not set. Please tear it off again.');
      } finally {
        setBusy(false);
        setTear(null);
      }
    },
    [append],
  );
  const recordGoRef = useRef(recordGo);
  useEffect(() => {
    recordGoRef.current = recordGo;
  });

  // The undo countdown.  Go is appended only when it runs out.  If the screen
  // unmounts (or the window changes) first, the timers are cleared and nothing
  // is recorded: an unconfirmed tear is not a Go.
  useEffect(() => {
    if (!tear || tear.committing || tear.windowKey !== wk) return;
    const tick = setInterval(() => setClock(Date.now()), 250);
    const commit = setTimeout(
      () => {
        recordGoRef.current(tear);
      },
      Math.max(0, tear.startedAt + UNDO_SECONDS * 1000 - Date.now()),
    );
    return () => {
      clearInterval(tick);
      clearTimeout(commit);
    };
  }, [tear, wk]);

  if (!data.ok || !ranked) return null;
  if (!settings.onboarded) return <Redirect href="/personal/onboarding" />;

  const top = candidates[0];
  const deck = deckPosition(passesSinceReset(session), ranked.dishCount);
  const tearing = tear !== null && tear.windowKey === wk;
  const reveal =
    !tearing &&
    session.state === 'pick' &&
    !deck.done &&
    revealedHere !== wk &&
    shouldReveal({
      enabled: settings.revealPick,
      windowKey: wk,
      revealedWindow: settings.revealedWindow,
      responded: hasResponse(events, wk),
      hasPick: !!top,
    });

  const another = (c: Candidate) =>
    run(() =>
      append({
        id: eventIds.another(wk, session.toggleSeq, c.dishId, c.restaurant.name),
        type: 'response',
        windowKey: wk,
        action: 'another',
        dishId: c.dishId,
        restaurant: c.restaurant.name,
      }),
    );

  const toggle = (action: Toggle) =>
    run(() =>
      append({
        id: eventIds.toggle(wk, action, session.toggleSeq),
        type: 'response',
        windowKey: wk,
        action,
        dishId: null,
        restaurant: null,
      }),
    );

  const turnOver = () => {
    setRevealedHere(wk);
    updateSettings({ revealedWindow: wk }).catch(() => undefined);
  };

  const showTicket = session.state === 'pick' && (tearing || (!deck.done && !!top && !reveal));
  const ticketCandidate = tearing ? tear.candidate : top;

  let content: React.ReactNode;
  if (session.state === 'go' && session.go) {
    content = <GoTicket data={data.data} session={session} busy={busy} run={run} />;
  } else if (session.state === 'skipped') {
    content = (
      <StateCard
        title="Lunch skipped"
        body="Nosh won’t suggest anything else for this lunch. Nothing is held against these dishes."
        action={{ label: 'Undo', onPress: () => toggle('undo_not_today'), testID: 'undo-not-today' }}
        busy={busy}
      />
    );
  } else if (showTicket && ticketCandidate) {
    content = (
      <FlipIn active={revealedHere === wk} reduceMotion={reduceMotion}>
        <Ticket
          key={`${wk}:${candidateKey(ticketCandidate.dishId, ticketCandidate.restaurant.name)}`}
          ref={ticketRef}
          c={ticketCandidate}
          pickNumber={deck.pickNumber}
          deckSize={DECK_SIZE}
          behind={deck.behind}
          busy={busy}
          reduceMotion={reduceMotion}
          undoLeft={tearing ? undoSecondsLeft(tear.startedAt, clock) : null}
          onNext={() => another(ticketCandidate)}
          committing={tearing && !!tear.committing}
          onTear={() => {
            if (busy || tearing) return; // a tear from an earlier lunch no longer counts
            const now = Date.now();
            setClock(now);
            setTear({ windowKey: wk, candidate: ticketCandidate, minute, startedAt: now });
          }}
          onUndo={() => setTear((cur) => (cur?.committing ? cur : null))}
          onOpenInfo={() => setInfo(ticketCandidate)}
        />
      </FlipIn>
    );
  } else if (deck.done) {
    content = <DeckEnd busy={busy} onAgain={() => toggle('reset_passes')} onNotToday={() => toggle('not_today')} />;
  } else if (reveal) {
    content = (
      <RevealCard
        dateLabel={revealDateLabel(lunch.date)}
        openAt={formatMinutes(minute)}
        reduceMotion={reduceMotion}
        onRevealed={turnOver}
      />
    );
  } else {
    content = (
      <StateCard
        title="Nothing open"
        body={`No restaurant here is open for lunch at ${formatMinutes(arrival)} on this day, or you’ve passed on every dish.${minute < LUNCH_LAST_SLOT ? ' Try another time.' : ''}`}
        action={
          session.skip.length > 0
            ? { label: 'Show passed dishes again', onPress: () => toggle('reset_passes'), testID: 'reset-passes' }
            : undefined
        }
        busy={busy}
      />
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 8) }]}>
      <StatusBar style="light" />
      <TopBar
        isToday={lunch.isToday}
        minute={session.go?.minute ?? (tearing ? tear.minute : minute)}
        earliest={lunch.earliestMinute}
        canChangeTime={session.state !== 'go' && !tearing}
        onChangeTime={(m) => setChosen({ key: wk, minute: m })}
      />
      {showTicket && ticketCandidate && (
        <ShownMarker windowKey={wk} pick={candidateKey(ticketCandidate.dishId, ticketCandidate.restaurant.name)} />
      )}
      {pending && <PendingBanner session={pending} />}
      <View style={styles.stage}>
        <View style={styles.column}>{content}</View>
      </View>
      {showTicket && (
        <ActionRow
          disabled={busy || tearing}
          hidden={tearing}
          onNotToday={() => toggle('not_today')}
          onAnother={() => ticketRef.current?.next()}
        />
      )}
      <PickInfoSheet c={info} day={lunch.day} onClose={() => setInfo(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: T.ground },
  stage: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 22,
    paddingTop: 6,
    paddingBottom: 22,
    alignItems: 'center',
  },
  column: { flex: 1, width: '100%', maxWidth: 400 },
});
