/** "Learn an opening": pure helpers for the guided walk through a named opening's book moves. */
import { OPENINGS, type Opening } from '../game/openings';
import type { Color } from 'chess.js';

/** The side an opening is usually learned from: defences and gambit replies are Black's choice. */
export function openingSide(o: Opening): Color {
  const root = o.name.split(':')[0]!;
  return /Defen[cs]e|Declined|Accepted|Countergambit/i.test(root) ? 'b' : 'w';
}

const isPrefix = (a: string[], b: string[]) => a.length < b.length && a.every((m, i) => m === b[i]);

/** Main openings (no variation suffix), shortest first within each side. */
export function mainOpenings(side?: Color): Opening[] {
  return OPENINGS.filter((o) => !o.name.includes(':') && (!side || openingSide(o) === side))
    .filter((o, i, all) => all.findIndex((x) => x.name === o.name) === i)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Openings that continue this one directly (no other bundled opening in between). */
export function continuations(o: Opening): Opening[] {
  const longer = OPENINGS.filter((x) => isPrefix(o.moves, x.moves));
  return longer
    .filter((x) => !longer.some((y) => y !== x && isPrefix(y.moves, x.moves)))
    .sort((a, b) => a.moves.length - b.moves.length || a.name.localeCompare(b.name));
}

/** Case-insensitive search on name or ECO code. */
export function searchOpenings(q: string, limit = 30): Opening[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return OPENINGS.filter((o) => o.name.toLowerCase().includes(s) || o.eco.toLowerCase() === s)
    .sort((a, b) => a.moves.length - b.moves.length)
    .slice(0, limit);
}

const PIECE: Record<string, string> = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };

/** "Nf3" → "Knight to f3", "exd4" → "Pawn takes on d4", "O-O" → "Castle kingside". */
export function describeSan(san: string): string {
  const s = san.replace(/[+#!?]+$/, '');
  const check = san.includes('#') ? ', checkmate' : san.includes('+') ? ', check' : '';
  if (s === 'O-O') return `Castle kingside${check}`;
  if (s === 'O-O-O') return `Castle queenside${check}`;
  const m = /^([KQRBN])?([a-h]?[1-8]?)(x)?([a-h][1-8])(=([QRBN]))?$/.exec(s);
  if (!m) return san;
  const piece = m[1] ? PIECE[m[1]]! : 'Pawn';
  const promo = m[6] ? `, promotes to ${PIECE[m[6]]!.toLowerCase()}` : '';
  return `${piece} ${m[3] ? 'takes on' : 'to'} ${m[4]}${promo}${check}`;
}

/** Whether ply `i` (0 = White's first move) is played by `side`. */
export const isSidePly = (side: Color, i: number) => (i % 2 === 0) === (side === 'w');
