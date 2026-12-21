/**
 * Opening moves for the human-like opponent. Maia-2 was trained without the first 10 plies of
 * each game (first_n_moves: 10 in its config), so its early-opening choices are not human-like.
 * Until then the bot follows the bundled ECO openings, weighting each continuation by how many
 * named lines use it. Pure and unit-tested.
 */
import { OPENINGS } from '../game/openings';

export const BOOK_PLIES = 10;

const strip = (san: string) => san.replace(/[+#!?]+$/, '');

/** Continuations from the bundled openings after `historySan`, with weights. */
export function bookMoves(historySan: string[]): { san: string; weight: number }[] {
  const h = historySan.map(strip);
  const counts = new Map<string, number>();
  for (const o of OPENINGS) {
    if (o.moves.length <= h.length) continue;
    if (!h.every((m, i) => strip(o.moves[i]!) === m)) continue;
    const next = o.moves[h.length]!;
    counts.set(next, (counts.get(next) ?? 0) + 1);
  }
  return [...counts].map(([san, weight]) => ({ san, weight })).sort((a, b) => b.weight - a.weight);
}

export function pickBookMove(historySan: string[], rand: () => number = Math.random): string | null {
  if (historySan.length >= BOOK_PLIES) return null;
  const list = bookMoves(historySan);
  if (!list.length) return null;
  const total = list.reduce((a, m) => a + m.weight, 0);
  let r = rand() * total;
  for (const m of list) {
    r -= m.weight;
    if (r <= 0) return m.san;
  }
  return list[0]!.san;
}
