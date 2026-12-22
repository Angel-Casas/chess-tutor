/**
 * Opening moves for the computer opponents: they follow the bundled ECO openings, weighting each
 * continuation by how many named lines use it. Pure and unit-tested.
 */
import { OPENINGS } from './openings';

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

export function pickBookMove(historySan: string[], rand: () => number = Math.random, maxPlies = BOOK_PLIES): string | null {
  if (historySan.length >= maxPlies) return null;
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
