/**
 * Opening repertoire: lines the player has prepared for one colour, kept as SAN move lists
 * and drilled with the same spaced repetition as puzzles. Pure and unit-tested; the engine
 * checks of the player's moves happen in the UI and are stored on the line.
 */
import { Chess, type Color } from 'chess.js';
import { START_EASE, type Grade, type SrsCard } from '../drills/srs';
import type { Verdict } from '../coach/classify';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Engine verdict on one of the player's own moves in a line. */
export interface MoveCheck {
  ply: number;
  san: string;
  verdict: Verdict;
  cpLoss: number;
  bestSan: string;
}

export interface RepLine extends SrsCard {
  id: string;
  /** The side the player plays in this line. */
  color: Color;
  name: string;
  /** SAN from the starting position, both sides. */
  moves: string[];
  createdAt: number;
  checks?: MoveCheck[];
}

/** Position key: piece placement, side to move, castling, en passant (no move counters), so transpositions match. */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/** Replays SAN from the start; returns canonical SAN, or the index of the first illegal move. */
export function replay(moves: string[]): { ok: true; sans: string[]; fens: string[] } | { ok: false; badIndex: number } {
  const c = new Chess();
  const sans: string[] = [];
  const fens: string[] = [c.fen()];
  for (let i = 0; i < moves.length; i++) {
    try {
      const m = c.move(moves[i]!);
      sans.push(m.san);
      fens.push(m.after);
    } catch {
      return { ok: false, badIndex: i };
    }
  }
  return { ok: true, sans, fens };
}

/** Plies (0-based) where `color` is to move. White moves on even plies. */
export const isPlayerPly = (color: Color, ply: number) => (ply % 2 === 0) === (color === 'w');

export function newLine(id: string, color: Color, name: string, moves: string[], now: number, checks?: MoveCheck[]): RepLine {
  return { id, color, name, moves, createdAt: now, checks, due: now, interval: 0, ease: START_EASE, reps: 0, lapses: 0 };
}

const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((m, i) => m === b[i]);

/**
 * Where a new line fits among the existing ones of the same colour:
 * `duplicate` if an existing line already contains it, `extends` if it continues an existing line
 * (that line should be replaced), otherwise `new`.
 */
export function placeLine(lines: RepLine[], color: Color, moves: string[]): { kind: 'duplicate' | 'new' } | { kind: 'extends'; lineId: string } {
  for (const l of lines) {
    if (l.color !== color) continue;
    if (isPrefix(moves, l.moves)) return { kind: 'duplicate' };
  }
  for (const l of lines) {
    if (l.color !== color) continue;
    if (isPrefix(l.moves, moves)) return { kind: 'extends', lineId: l.id };
  }
  return { kind: 'new' };
}

/**
 * The player's prepared moves per position (transpositions merged), for one colour.
 * Map: positionKey → SAN → ids of the lines that play it.
 */
export function playerMoves(lines: RepLine[], color: Color): Map<string, Map<string, string[]>> {
  const out = new Map<string, Map<string, string[]>>();
  for (const l of lines) {
    if (l.color !== color) continue;
    const r = replay(l.moves);
    if (!r.ok) continue;
    r.sans.forEach((san, ply) => {
      if (!isPlayerPly(color, ply)) return;
      const key = positionKey(r.fens[ply]!);
      const bySan = out.get(key) ?? new Map<string, string[]>();
      bySan.set(san, [...(bySan.get(san) ?? []), l.id]);
      out.set(key, bySan);
    });
  }
  return out;
}

/** Positions where the player has prepared more than one move: the trainer can't know which one is "yours". */
export function conflicts(lines: RepLine[], color: Color): { key: string; moves: string[]; lineIds: string[] }[] {
  const out: { key: string; moves: string[]; lineIds: string[] }[] = [];
  for (const [key, bySan] of playerMoves(lines, color)) {
    if (bySan.size > 1) out.push({ key, moves: [...bySan.keys()], lineIds: [...new Set([...bySan.values()].flat())] });
  }
  return out;
}

/** Opponent replies already covered by the player's lines in a position (opponent to move). */
export function coveredReplies(lines: RepLine[], color: Color, fen: string): string[] {
  const key = positionKey(fen);
  const out = new Set<string>();
  for (const l of lines) {
    if (l.color !== color) continue;
    const r = replay(l.moves);
    if (!r.ok) continue;
    r.sans.forEach((san, ply) => {
      if (!isPlayerPly(color, ply) && positionKey(r.fens[ply]!) === key) out.add(san);
    });
  }
  return [...out];
}

// ---- Training --------------------------------------------------------------------------

export type TrainAnswer =
  | { kind: 'correct' }
  /** A move the player prepared for this position in another line: not a mistake, but this line goes elsewhere. */
  | { kind: 'other_line'; expected: string }
  | { kind: 'wrong'; expected: string };

/** Judges the player's move at `ply` of a line. */
export function judgeTrainMove(line: RepLine, ply: number, playedSan: string, prepared: Map<string, Map<string, string[]>>): TrainAnswer {
  const expected = line.moves[ply]!;
  if (playedSan === expected) return { kind: 'correct' };
  const r = replay(line.moves.slice(0, ply));
  if (r.ok) {
    const bySan = prepared.get(positionKey(r.fens[ply]!));
    if (bySan?.has(playedSan)) return { kind: 'other_line', expected };
  }
  return { kind: 'wrong', expected };
}

/** A run through a line: any wrong move fails it; otherwise wrong-free with retries counts as hard. */
export function gradeLine(mistakes: number, otherLineDetours: number): Grade {
  if (mistakes > 0) return 'again';
  return otherLineDetours > 0 ? 'hard' : 'good';
}

export function dueLines(lines: RepLine[], now: number, color?: Color): RepLine[] {
  return lines
    .filter((l) => l.due <= now && (!color || l.color === color))
    .sort((a, b) => (a.lastGrade === 'again' ? 0 : 1) - (b.lastGrade === 'again' ? 0 : 1) || a.due - b.due || a.moves.length - b.moves.length);
}

// ---- Games vs repertoire -------------------------------------------------------------------

export type Deviation =
  | { kind: 'none' }
  /** The game never reached a position from your repertoire for this colour. */
  | { kind: 'no_repertoire' }
  /** You played something else where you had a prepared move. */
  | { kind: 'you'; ply: number; played: string; expected: string[] }
  /** Your opponent left your preparation (good to know: maybe add a line). */
  | { kind: 'opponent'; ply: number; played: string; covered: string[] }
  /** The game followed your repertoire until the prepared moves ran out. */
  | { kind: 'end_of_prep'; ply: number };

/** Where a game left the player's repertoire, walking positions so transpositions count. */
export function firstDeviation(gameSans: string[], color: Color, lines: RepLine[]): Deviation {
  const mine = lines.filter((l) => l.color === color);
  if (!mine.length) return { kind: 'no_repertoire' };
  const prepared = playerMoves(mine, color);
  // All positions in the repertoire, with the replies the lines contain there.
  const known = new Set<string>();
  for (const l of mine) {
    const r = replay(l.moves);
    if (r.ok) r.fens.forEach((f) => known.add(positionKey(f)));
  }
  const c = new Chess();
  let inBook = false;
  for (let ply = 0; ply < gameSans.length; ply++) {
    const key = positionKey(c.fen());
    if (!known.has(key)) return inBook ? { kind: 'end_of_prep', ply } : { kind: 'no_repertoire' };
    inBook = true;
    let san: string;
    try {
      san = c.move(gameSans[ply]!).san;
    } catch {
      return { kind: 'end_of_prep', ply };
    }
    if (isPlayerPly(color, ply)) {
      const bySan = prepared.get(key);
      if (!bySan) return { kind: 'end_of_prep', ply };
      if (!bySan.has(san)) return { kind: 'you', ply, played: san, expected: [...bySan.keys()] };
    } else if (!known.has(positionKey(c.fen()))) {
      c.undo();
      const covered = coveredReplies(mine, color, c.fen());
      if (!covered.length) return { kind: 'end_of_prep', ply };
      return { kind: 'opponent', ply, played: san, covered };
    }
  }
  return inBook ? { kind: 'end_of_prep', ply: gameSans.length } : { kind: 'no_repertoire' };
}

/** "12. Nf3" / "12... Nf6" style label for a ply. */
export function moveLabel(ply: number, san: string): string {
  const n = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${n}. ${san}` : `${n}... ${san}`;
}
