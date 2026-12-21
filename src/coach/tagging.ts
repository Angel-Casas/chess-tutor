import { Chess, type Color } from 'chess.js';
import { detectPhase, materialFor, playUciLine, type Phase } from '../game/chessUtil';
import { isError, type Verdict } from './classify';
import { MATE_CP } from '../engine/uci';
import type { WeaknessTag } from './types';

/**
 * Heuristic mistake tagging (see docs/DESIGN.md §3). Engine-driven: the PVs come
 * from Stockfish, we only inspect what happens along them. Pure and unit-tested.
 */
export interface TagInput {
  fenBefore: string;
  /** Move actually played, UCI. */
  playedUci: string;
  /** Engine best line from fenBefore, UCI. */
  bestPv: string[];
  /** Engine best line for the opponent from the position after the played move, UCI. */
  replyPv: string[];
  /** Eval of the best move, mover's POV, cp. */
  bestCp: number;
  /** Eval after the played move, mover's POV, cp. */
  playedCp: number;
  verdict: Verdict;
  ply: number;
}

/**
 * Material change (mover's POV, in pawns) after playing the first `plies` moves of a line.
 * If the line stops in the middle of an exchange (last move was a capture) it is extended
 * by up to two plies so recaptures are counted.
 */
export function materialSwing(fen: string, pv: string[], mover: Color, plies: number): number {
  const start = materialFor(fen, mover);
  const moves = playUciLine(fen, pv, plies + 2);
  let n = Math.min(plies, moves.length);
  while (n < moves.length && moves[n - 1]?.captured) n++;
  const last = moves[n - 1];
  return last ? materialFor(last.after, mover) - start : 0;
}

function kingFile(fen: string, color: Color): number | null {
  const c = new Chess(fen);
  const board = c.board();
  for (const row of board) {
    for (const sq of row) {
      if (sq && sq.type === 'k' && sq.color === color) return sq.square.charCodeAt(0) - 97;
    }
  }
  return null;
}

export function phaseOf(fen: string, ply: number): Phase {
  return detectPhase(fen, ply);
}

export function tagMistake(input: TagInput): WeaknessTag[] {
  if (!isError(input.verdict)) return [];
  const tags = new Set<WeaknessTag>();
  const mover: Color = (input.fenBefore.split(' ')[1] as Color) ?? 'w';
  const phase = detectPhase(input.fenBefore, input.ply);

  const played = playUciLine(input.fenBefore, [input.playedUci], 1)[0];
  if (!played) return [];
  const fenAfter = played.after;

  // Hanging piece: the opponent's best reply wins material we did not get back.
  // Measured from fenBefore so a capture we made with the played move is counted.
  const replyMoves = playUciLine(fenAfter, input.replyPv, 4);
  if (replyMoves[0]?.captured) {
    const net = materialSwing(input.fenBefore, [input.playedUci, ...input.replyPv], mover, 5);
    if (net <= -2) tags.add('hanging_piece');
  }

  // Missed tactic: the best line wins material, gives a forced mate, or begins with check/capture
  // leading to a big gain we did not take.
  const bestFirst = input.bestPv[0];
  if (bestFirst && bestFirst !== input.playedUci) {
    const gain = materialSwing(input.fenBefore, input.bestPv, mover, 5);
    const bestIsMate = input.bestCp >= MATE_CP - 100;
    if (bestIsMate || gain >= 2) tags.add('missed_tactic');
  }

  // King safety: we walk into a mating attack, or weaken the pawn shield / move the king in the middlegame.
  const playedIsMateAgainst = input.playedCp <= -(MATE_CP - 100);
  const replyGivesCheck = replyMoves.slice(0, 1).some((m) => m.san.includes('+'));
  if (playedIsMateAgainst) tags.add('king_safety');
  if (phase !== 'endgame') {
    if (played.piece === 'k' && !played.isKingsideCastle() && !played.isQueensideCastle()) {
      tags.add('king_safety');
    }
    if (played.piece === 'p') {
      const kf = kingFile(input.fenBefore, mover);
      const pf = played.from.charCodeAt(0) - 97;
      if (kf !== null && Math.abs(kf - pf) <= 1 && (kf >= 5 || kf <= 2)) tags.add('king_safety');
    }
    if (replyGivesCheck && input.playedCp <= -300) tags.add('king_safety');
  }

  if (phase === 'opening') tags.add('opening_phase');
  if (phase === 'endgame') tags.add('endgame_technique');

  return [...tags];
}
