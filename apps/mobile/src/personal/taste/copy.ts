/** The words on Today, chosen by plain rules from what the data and the history say. */

import type { Candidate } from '../rank';
import type { PilotData } from '../types';
import { ROAD_MIN } from '../map/atlas';
import { likeness } from '../variety';

/** The dish the user enjoys that this one eats most like, if any road links them. */
export function eatsLike(data: PilotData, liked: readonly number[], dishId: number): { id: number; shared: string } | null {
  let best: { id: number; shared: string } | null = null;
  let score = 0;
  for (const id of liked) {
    if (id === dishId) continue;
    // Earlier dishes win ties, as in the ranking.
    const hit = likeness(data.nb, id, dishId);
    if (hit.score >= ROAD_MIN && hit.score > score && data.dishes[id]) {
      best = { id, shared: hit.shared };
      score = hit.score;
    }
  }
  return best;
}

/** The same as names; what the server said goes first. */
function likeOf(data: PilotData, liked: readonly number[], c: Candidate): { name: string; shared: readonly string[] } | null {
  if (c.like !== undefined) return c.like;
  const like = eatsLike(data, liked, c.dishId);
  return like && { name: data.dishes[like.id].name, shared: like.shared.split(', ').filter(Boolean) };
}

/** "Tonkotsu ramen" inside a sentence.  Later capitals ("Hue", "BLT") stay. */
export function midSentence(name: string): string {
  const first = name.split(' ')[0];
  return /^[A-Z][^A-Z]*$/.test(first) ? name[0].toLowerCase() + name.slice(1) : name;
}

/**
 * The line under the dish name.  Someone who has not logged a lunch yet gets the
 * dish explained; after that, the dish it eats like, when there is one.
 */
export function pickCaption(data: PilotData, c: Candidate, liked: readonly number[], lunches: number): string {
  if (liked.includes(c.dishId)) return 'One you already enjoy.';
  if (lunches > 0 && c.kind === 'broader') return `Something further out. ${c.dish.desc}`;
  const like = lunches > 0 ? likeOf(data, liked, c) : null;
  if (!like) return c.dish.desc;
  const shared = like.shared.slice(0, 2).join(' and ');
  return `${c.kind === 'adjacent' ? 'A step from' : 'Eats like'} your ${midSentence(like.name)}${shared ? `: both built on ${shared}` : ''}.`;
}

/** The hint on a face-down pick.  Never names the dish. */
export function pickClue(data: PilotData, c: Candidate, liked: readonly number[]): string {
  if (liked.includes(c.dishId)) return 'One clue: you already enjoy it.';
  if (c.kind === 'broader') return 'One clue: it’s further out than the dishes you love.';
  const like = likeOf(data, liked, c);
  return like
    ? `One clue: ${c.kind === 'adjacent' ? 'it’s a step from' : 'it eats like'} your ${midSentence(like.name)}.`
    : 'One dish at one restaurant.';
}

/** The sticker on the painting: only for a dish neither eaten nor named as one the user enjoys. */
export function stickerFor(c: Pick<Candidate, 'isNew'>): string | null {
  return c.isNew ? 'New to you' : null;
}

/** Widths of ASCII 32 to 126 in the headline font, in thousandths of its size. */
const WIDTHS = [
  214, 289, 364, 624, 617, 974, 730, 181, 318, 318, 456, 514, 204, 340, 249, 358, 639, 339, 588, 592, 625, 594, 633,
  509, 639, 635, 257, 236, 514, 514, 514, 413, 976, 690, 657, 662, 670, 594, 563, 696, 691, 278, 357, 666, 489, 900,
  750, 699, 626, 698, 658, 628, 553, 689, 661, 965, 679, 634, 565, 315, 358, 315, 562, 536, 283, 573, 618, 558, 619,
  566, 395, 583, 609, 264, 270, 579, 263, 920, 609, 593, 617, 618, 427, 536, 390, 602, 562, 847, 569, 580, 514, 336,
  252, 336, 514,
];
/** Headlines are set tight. */
export const TRACKING = -0.035;

function wordWidth(word: string): number {
  let w = 0;
  for (const ch of word.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) {
    w += (WIDTHS[ch.charCodeAt(0) - 32] ?? 620) / 1000 + TRACKING;
  }
  return w;
}

/** How many lines `text` takes at `size` in `width`, with `tail` points after the last word (the flag). */
export function linesAt(text: string, size: number, width: number, tail: number): number {
  const space = (WIDTHS[0] / 1000 + TRACKING) * size;
  const words = text.split(' ').map((w) => wordWidth(w) * size);
  let lines = 1;
  let x = 0;
  words.forEach((w, i) => {
    const need = w + (i === words.length - 1 ? tail : 0);
    if (x > 0 && x + space + need > width) {
      lines += 1;
      x = need;
    } else {
      x += (x > 0 ? space : 0) + need;
    }
    if (need > width) lines += 9; // a single word that cannot fit
  });
  return lines;
}

/** The mockup's title sizes, then two-line sizes for long names.  Never cut off, never smaller than 26. */
export function titleSize(name: string, width: number, flag = 1.05): { size: number; lines: number } {
  const room = width - 6; // measured widths are never quite the drawn ones
  for (const size of [56, 54, 48, 44, 40]) if (linesAt(name, size, room, size * flag) === 1) return { size, lines: 1 };
  for (const size of [36, 33, 30, 28]) if (linesAt(name, size, room, size * flag) <= 2) return { size, lines: 2 };
  return { size: 26, lines: Math.min(3, linesAt(name, 26, room, 26 * flag)) };
}
