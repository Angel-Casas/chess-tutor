/**
 * "Find the engine idea": positions from the player's own games where the engine's best move
 * is one humans tend to miss (a sacrifice, a quiet move when captures and checks are on the
 * board, a retreat, a king walk, an underpromotion) AND it is clearly better than the
 * second-best move, so there is one idea to find. Pure and unit-tested.
 */
import { Chess, type Move } from 'chess.js';
import type { MoveAnalysis } from '../coach/types';
import { materialFor, PIECE_VALUE } from '../game/chessUtil';

export type IdeaKind = 'sacrifice' | 'quiet_move' | 'retreat' | 'king_walk' | 'underpromotion';

export const IDEA_LABEL: Record<IdeaKind, string> = {
  sacrifice: 'Sacrifice',
  quiet_move: 'Quiet move',
  retreat: 'Retreat',
  king_walk: 'King walk',
  underpromotion: 'Underpromotion',
};

export const IDEA_HINT: Record<IdeaKind, string> = {
  sacrifice: 'The best move gives up material on purpose. What does it gain?',
  quiet_move: 'Captures and checks are tempting, but the best move is a quiet one.',
  retreat: 'The strongest move goes backwards.',
  king_walk: 'The king itself has an important job here.',
  underpromotion: 'Promote, but not to a queen.',
};

/** Best move must beat the second-best by at least this much (cp, clamped) to be a puzzle. */
export const MIN_GAP = 80;
/** Skip positions where the mover is already lost, or where several moves win easily. */
export const LOST_CP = -300;
export const EASY_WIN_CP = 500;

const clamp = (v: number) => Math.max(-1000, Math.min(1000, v));

/** True if, after `m`, the opponent can win the moved piece (undefended, or by a cheaper piece). */
export function offersMaterial(m: Move): boolean {
  if (m.piece === 'k') return false;
  const after = new Chess(m.after);
  const captures = after.moves({ verbose: true }).filter((r) => r.to === m.to && r.captured);
  if (captures.length === 0) return false;
  const value = PIECE_VALUE[m.promotion ?? m.piece];
  const gained = m.captured ? PIECE_VALUE[m.captured] : 0;
  // Is the destination defended by the mover? Test by letting the opponent capture and looking for a recapture.
  for (const c of captures) {
    const attacker = PIECE_VALUE[c.piece];
    if (attacker < value && value - gained >= 2) return true;
    const afterCap = new Chess(c.after);
    const recaptures = afterCap.moves({ verbose: true }).filter((r) => r.to === m.to && r.captured);
    if (recaptures.length === 0 && value - gained >= 2) return true;
  }
  return false;
}

/** Material change (mover POV, pawns) after exactly `n` plies of the line; null if the line is shorter. */
export function materialAt(fen: string, lineSan: string[], n: number): { delta: number; lastWasCapture: boolean } | null {
  if (lineSan.length < n) return null;
  const c = new Chess(fen);
  const mover = c.turn();
  const start = materialFor(fen, mover);
  let lastWasCapture = false;
  for (const san of lineSan.slice(0, n)) {
    try {
      lastWasCapture = !!c.move(san).captured;
    } catch {
      return null;
    }
  }
  return { delta: materialFor(c.fen(), mover) - start, lastWasCapture };
}

/**
 * True when the engine line gives up material and keeps it down: at least 2 pawns down right
 * after the opponent's reply AND still at the end of the line, with the line not stopping
 * in the middle of an exchange (engine lines are truncated, so a final capture proves nothing).
 */
export function lineSacrifices(fen: string, lineSan: string[]): boolean {
  const early = materialAt(fen, lineSan, 2);
  const late = materialAt(fen, lineSan, Math.min(lineSan.length, 6));
  if (!early || !late || late.lastWasCapture) return false;
  return early.delta <= -2 && late.delta <= -2;
}

export function ideaKinds(m: MoveAnalysis): IdeaKind[] {
  const c = new Chess(m.fenBefore);
  let best: Move;
  try {
    best = c.move({ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), promotion: m.bestUci[4] });
  } catch {
    return [];
  }
  const kinds: IdeaKind[] = [];
  const isCapture = !!best.captured;
  const isCheck = best.san.includes('+') || best.san.includes('#');

  if (best.promotion && best.promotion !== 'q') kinds.push('underpromotion');
  if (offersMaterial(best) || lineSacrifices(m.fenBefore, m.bestLineSan)) kinds.push('sacrifice');

  if (!isCapture && !isCheck) {
    // "Quiet move" only when the natural alternative was forcing: the player, or the engine's
    // second choice, went for a capture or a check instead.
    const forcing = (san: string | undefined) => !!san && /x|\+|#/.test(san);
    const tempting = forcing(m.san) || forcing(m.alternatives[1]?.san);
    if (tempting && !kinds.includes('sacrifice')) kinds.push('quiet_move');
    const fromRank = Number(best.from[1]);
    const toRank = Number(best.to[1]);
    const backwards = best.color === 'w' ? toRank < fromRank : toRank > fromRank;
    if (backwards && best.piece !== 'p' && best.piece !== 'k') kinds.push('retreat');
  }
  if (best.piece === 'k' && !best.isKingsideCastle() && !best.isQueensideCastle() && m.phase !== 'endgame') kinds.push('king_walk');
  return kinds;
}

export interface EngineIdea {
  kinds: IdeaKind[];
  /** Best minus second-best, mover POV, clamped cp. */
  gap: number;
}

/**
 * Decides whether a position from the player's game is an "engine idea" puzzle.
 * Requires: the player did not play the engine move, a counterintuitive best move,
 * a clear gap to the second-best move, and a position that is neither lost nor trivially won.
 */
export function findEngineIdea(m: MoveAnalysis): EngineIdea | null {
  if (m.uci === m.bestUci) return null;
  const [first, second] = m.alternatives;
  if (!first || !second || first.uci !== m.bestUci) return null;
  const best = clamp(first.cp);
  if (best <= LOST_CP) return null;
  if (clamp(second.cp) >= EASY_WIN_CP) return null;
  const gap = best - clamp(second.cp);
  if (gap < MIN_GAP) return null;
  const kinds = ideaKinds(m);
  if (kinds.length === 0) return null;
  return { kinds, gap };
}
