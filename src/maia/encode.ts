/**
 * Maia-2 input/output encoding, ported from the official CSSLab maia2 package (MIT):
 * `board_to_tensor`, `preprocessing`, `map_to_category` and `mirror_move` in maia2/utils.py and
 * maia2/inference.py. Positions with Black to move are mirrored so the side to move is always White.
 * Pure and unit-tested against fixtures written by scripts/export-maia.py.
 */
import { Chess } from 'chess.js';
import movesJson from '../data/maia2-moves.json';

export const MAIA_MOVES = movesJson as string[];
export const MOVE_INDEX = new Map(MAIA_MOVES.map((m, i) => [m, i]));
export const BOARD_SIZE = 18 * 64;

/** Maia-2's rating buckets: <1100, 1100-1199, …, 1900-1999, ≥2000. */
export function eloCategory(elo: number): number {
  if (elo < 1100) return 0;
  if (elo >= 2000) return 10;
  return Math.floor((elo - 1100) / 100) + 1;
}

const mirrorSq = (sq: string) => `${sq[0]}${9 - Number(sq[1])}`;
export const mirrorUci = (uci: string) => mirrorSq(uci.slice(0, 2)) + mirrorSq(uci.slice(2, 4)) + uci.slice(4);

const PIECE_CH: Record<string, number> = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

export interface Encoded {
  board: Float32Array;
  /** Policy indices of the legal moves, in the same order as `legalUci`. */
  legal: number[];
  /** Legal moves in the real (unmirrored) orientation. */
  legalUci: string[];
  flipped: boolean;
}

export function encodeFen(fen: string): Encoded {
  const c = new Chess(fen);
  const flipped = c.turn() === 'b';
  const board = new Float32Array(BOARD_SIZE);
  const set = (ch: number, rank: number, file: number) => {
    board[ch * 64 + rank * 8 + file] = 1;
  };

  // c.board()[0] is rank 8. Mirroring flips ranks and swaps colours.
  c.board().forEach((row, r8) => {
    row.forEach((p, file) => {
      if (!p) return;
      let rank = 7 - r8;
      let white = p.color === 'w';
      if (flipped) {
        rank = 7 - rank;
        white = !white;
      }
      set(PIECE_CH[p.type]! + (white ? 0 : 6), rank, file);
    });
  });

  // After mirroring the side to move is always White.
  board.fill(1, 12 * 64, 13 * 64);

  const castling = fen.split(' ')[2] ?? '-';
  const rights = flipped ? [castling.includes('k'), castling.includes('q'), castling.includes('K'), castling.includes('Q')] : [castling.includes('K'), castling.includes('Q'), castling.includes('k'), castling.includes('q')];
  rights.forEach((has, i) => {
    if (has) board.fill(1, (13 + i) * 64, (14 + i) * 64);
  });

  const ep = fen.split(' ')[3];
  if (ep && ep !== '-') {
    const sq = flipped ? mirrorSq(ep) : ep;
    set(17, Number(sq[1]) - 1, sq.charCodeAt(0) - 97);
  }

  const legal: number[] = [];
  const legalUci: string[] = [];
  for (const m of c.moves({ verbose: true })) {
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    const idx = MOVE_INDEX.get(flipped ? mirrorUci(uci) : uci);
    if (idx === undefined) continue;
    legal.push(idx);
    legalUci.push(uci);
  }
  return { board, legal, legalUci, flipped };
}

export interface MaiaMove {
  uci: string;
  /** Probability that a player at this rating picks the move. */
  p: number;
}

export interface MaiaPrediction {
  moves: MaiaMove[];
  /** Win probability for White, from Maia's value head. */
  winWhite: number;
}

/** Softmax over the legal moves only, sorted by probability. */
export function decode(enc: Encoded, policy: ArrayLike<number>, value: number): MaiaPrediction {
  let max = -Infinity;
  for (const i of enc.legal) max = Math.max(max, policy[i]!);
  const exps = enc.legal.map((i) => Math.exp(policy[i]! - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  const moves = enc.legalUci.map((uci, k) => ({ uci, p: exps[k]! / sum })).sort((a, b) => b.p - a.p);
  const stm = Math.min(1, Math.max(0, value / 2 + 0.5));
  return { moves, winWhite: enc.flipped ? 1 - stm : stm };
}

/**
 * Picks a human-like move: samples among moves a player at this rating plays at least
 * `minP` of the time, so the bot varies its play without choosing near-impossible moves.
 */
export function sampleMove(pred: MaiaPrediction, rand: () => number = Math.random, minP = 0.05): string | null {
  const pool = pred.moves.filter((m) => m.p >= minP);
  const list = pool.length ? pool : pred.moves.slice(0, 1);
  const total = list.reduce((a, m) => a + m.p, 0);
  let r = rand() * total;
  for (const m of list) {
    r -= m.p;
    if (r <= 0) return m.uci;
  }
  return list[list.length - 1]?.uci ?? null;
}

/**
 * Keeps only the given moves (e.g. the engine's top moves) and renormalises. Used in the early
 * opening, where Maia-2 alone is unreliable: Maia then picks among moves the engine finds sound.
 * If Maia gives them all ~0, they become equally likely.
 */
export function restrictTo(pred: MaiaPrediction, ucis: string[]): MaiaPrediction {
  const keep = pred.moves.filter((m) => ucis.includes(m.uci));
  const total = keep.reduce((a, m) => a + m.p, 0);
  const moves = total > 1e-6 ? keep.map((m) => ({ ...m, p: m.p / total })) : keep.map((m) => ({ ...m, p: 1 / keep.length }));
  return { moves, winWhite: pred.winWhite };
}
