/** One lunch's session as the app keeps it: opening it, and what an answer changes.  Plain functions. */

import type { Point } from '../personal/area/areas';
import type { PickSnapshot } from '../personal/events';
import { sortError, type ServerApi } from './api';
import type { ServerDay } from './cache';
import { chooseOption } from './choose';
import type { Blocker, DishResponse, DishResponseResult, OptionsRequest, PickOption, ServerProposal, ServerSession } from './types';

/** Picks at each lunch. */
export const MAX_PICKS = 3;

/** Go and Not today end the lunch. */
export const isFinal = (s: ServerSession) => s.state === 'accepted' || s.state === 'skipped';

interface OpenInput {
  windowKey: string;
  area: string;
  /** Null when it is not used, not known, or too rough for a walk. */
  position: Point | null;
  /** What the phone had, or null. */
  before: ServerDay | null;
  isToday: boolean;
  /** The open pick may give way to a closer one: `canSwap`, and the lunch's reminder has not come. */
  swap: boolean;
}

/** A pick opened before the day of its lunch, not on screen that day yet, with nothing answered (D070).  The server checks what it can too. */
export function canSwap(day: ServerDay | null, isToday: boolean): boolean {
  const pick = day?.session.current_proposal;
  return isToday && !!pick && day.ahead && day.seen !== pick.id && day.session.picks_left === MAX_PICKS;
}

/** What the server could pick, for the phone to choose from.  Without a position there is nothing to choose by. */
export async function findOptions(
  api: ServerApi,
  { windowKey, area, position }: Pick<OpenInput, 'windowKey' | 'area' | 'position'>,
  /** For something else than a first pick. */
  what: Pick<OptionsRequest, 'after_another' | 'repick' | 'price_limit_cents'> = {},
  signal?: AbortSignal,
): Promise<PickOption[]> {
  if (!position) return [];
  try {
    return (await api.listOptions({ meal_window_key: windowKey, area, nearby: true, ...what }, signal)).options;
  } catch (e) {
    const { kind } = sortError(e);
    if (kind === 'offline' || kind === 'signed_out') throw e;
    return []; // the server then picks by itself
  }
}

/**
 * Opens the session, with a pick close to the phone where the server still has to
 * pick.  While a pick is open and can still be eaten, there are no options and it stays,
 * except when it may be swapped.
 */
export async function openDay(api: ServerApi, i: OpenInput, signal?: AbortSignal): Promise<ServerDay> {
  const { windowKey, area, position, before, isToday } = i;
  const swap = i.swap && position !== null && { repick: true };
  const options = before && isFinal(before.session) ? [] : await findOptions(api, i, { ...swap }, signal);
  const choice = chooseOption(options, area, position);
  const session = await api.openSession(
    { meal_window_key: windowKey, area, ...(choice && { offering_id: choice.option.offering_id, ...swap }) },
    signal,
  );
  const day = mergeDay(before, session, area, options);
  const same = day.session.current_proposal?.id === before?.session.current_proposal?.id;
  // Swapped by the phone itself, so nothing was taken back.
  return { ...day, ahead: same ? (before?.ahead ?? false) : !isToday, ...(swap && options.length > 0 && { replaced: false }) };
}

const areaOf = (options: readonly PickOption[], p: ServerProposal | null) =>
  options.find((o) => o.place_id === p?.place_id && o.dish_id === p.dish?.id)?.area ?? null;

export function mergeDay(before: ServerDay | null, session: ServerSession, area: string, options: PickOption[]): ServerDay {
  // Another session for the same lunch: the account's data was deleted in between.
  const was = before?.session.id === session.id ? before : null;
  const old = was?.session.current_proposal ?? null;
  const now = session.current_proposal;
  const other = old !== null && old.id !== now?.id && !isFinal(session);
  // Answered on another device, not taken back by the system.
  const answered = other && (session.picks_left ?? 0) < (was?.session.picks_left ?? 0);
  const known = options.length ? options : (was?.options ?? []);
  return {
    windowKey: session.meal_window_key,
    area,
    session,
    options: known,
    pickArea: areaOf(known, now) ?? (old && old.id === now?.id ? (was?.pickArea ?? null) : null),
    passed: answered && old?.dish ? [...(was?.passed ?? []), old.dish.id] : (was?.passed ?? []),
    go: was?.go ?? null,
    goId: was?.goId ?? null,
    sent: was?.sent ?? null,
    handoffs: was?.handoffs ?? [],
    replaced: other && !answered ? was?.area === area : (was?.replaced ?? false),
    ahead: was?.ahead ?? false,
    seen: was?.seen ?? null,
  };
}

/** After the server has saved an answer. */
export function answerDay(
  day: ServerDay,
  p: ServerProposal,
  response: DishResponse,
  result: DishResponseResult,
  { go = null, options = [] }: { go?: PickSnapshot | null; options?: PickOption[] },
): ServerDay {
  const known = options.length ? options : day.options;
  const next = response === 'another' ? result.next_proposal : null;
  const left = Math.max(0, (day.session.picks_left ?? MAX_PICKS) - 1);
  return {
    ...day,
    session: {
      ...day.session,
      state: result.session_state,
      current_proposal: next,
      picks_left: result.session_state === 'active' || result.session_state === 'exhausted' ? left : 0,
      nothing_fits: null,
    },
    options: known,
    pickArea: areaOf(known, next),
    passed: response === 'another' && p.dish && !day.passed.includes(p.dish.id) ? [...day.passed, p.dish.id] : day.passed,
    go: response === 'go' ? go : day.go,
    goId: response === 'go' ? p.id : day.goId,
    sent: null,
    replaced: false,
  };
}

const BLOCKED: Record<Blocker, string> = {
  food_limits: 'what you don’t eat',
  price: 'your price limit',
  hours: 'opening hours',
  holiday: 'the holiday',
  already_seen: 'dishes you had or saw lately',
  none_published: 'no dishes here yet',
  unsuitable: 'dishes that don’t suit lunch',
};

/** "What got in the way: your price limit and opening hours." */
export function blockedText(blocked: readonly Blocker[]): string {
  const words = blocked.map((b) => BLOCKED[b]).filter(Boolean).slice(0, 3);
  if (!words.length) return 'Nosh found no dish for this lunch.';
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return `What got in the way: ${list}.`;
}
