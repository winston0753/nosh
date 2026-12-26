/**
 * The server's Today in the words and buttons the screens draw.  Plain: what the phone
 * never has to say (no connection, a sign-in that ended) becomes a message on the sheet, or,
 * while there is still a pick to read, one line under the tabs.
 */

import type { Today, TodayAction, TodayNotice, TodayView } from '../personal/useToday';
import type { ServerProblem, ServerToday } from './useServerToday';

export const WAKING = 'Nosh’s server may be waking up. This can take a few seconds.';
const SKIPPED = 'Nosh won’t suggest anything else for this lunch. Nothing is held against these dishes.';

const way = (p: ServerProblem, t: ServerToday, signOut: () => void): TodayAction =>
  p.kind === 'signed_out'
    ? { label: 'Sign in again', onPress: signOut, testID: 'sign-in-again' }
    : { label: 'Try again', onPress: t.retry, testID: 'try-again' };

function viewOf(t: ServerToday, signOut: () => void): TodayView {
  const { view, problem } = t;
  switch (view.kind) {
    case 'waiting':
      if (problem) return { kind: 'message', title: problem.title, body: problem.body, actions: [way(problem, t, signOut)] };
      // Still `waiting`, so that the map keeps to what it has.
      return t.slow ? { kind: 'waiting', words: WAKING } : view;
    case 'skipped':
      // Only the five seconds before it is sent can be undone.
      if (t.undo && !t.undo.saving) return view;
      return { kind: 'message', title: 'Lunch skipped', body: SKIPPED, actions: [] };
    case 'third':
      return { kind: 'message', title: 'That’s today’s three', body: 'Skipping a pick doesn’t count against it. Nosh looks again for your next lunch.', actions: [] };
    case 'closed': {
      const raise = t.nothingFits?.raise;
      const next = raise
        ? 'Your usual limit stays as it is.'
        : t.nothingFits?.holiday
          ? 'Nosh looks again for your next lunch.'
          : 'You can change your limits and your area in You.';
      return {
        kind: 'message',
        title: 'Nothing fits',
        body: `${t.nothingFits?.words ?? ''} ${next}`,
        actions: raise ? [{ label: raise.label, onPress: t.raisePrice, testID: 'raise-price' }] : [],
      };
    }
    default:
      return view;
  }
}

function noticeOf(t: ServerToday, signOut: () => void): TodayNotice | null {
  const { problem, view, note, pending } = t;
  if (view.kind === 'waiting') return null; // the sheet says it
  if (problem) {
    const { label, onPress } = way(problem, t, signOut);
    return { text: `${problem.title}. ${label}`, why: problem.body, hint: label, onPress };
  }
  // A lunch that waits for its answer goes first.
  return note !== null && !pending ? { text: note, why: 'The dish can no longer be eaten there', hint: 'Hides this line', onPress: t.seeNote } : null;
}

export function screenToday(t: ServerToday, signOut: () => void): Today {
  return { ...t, view: viewOf(t, signOut), notice: noticeOf(t, signOut) };
}
