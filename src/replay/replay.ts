/**
 * "Second chance": replay the moment a game turned, against the engine, until you find a better path.
 * Pure helpers (no engine, no DOM) so the rules are unit-tested.
 */
import type { Color } from 'chess.js';
import type { MoveAnalysis, WeaknessTag } from '../coach/types';

/** How many of your moves a replay lasts, counting the turning-point move itself. */
export const REPLAY_MOVES = 5;
/** The turning-point move must be at least "good" (≤ this cp loss) to count as a better path. */
export const FIRST_MOVE_MAX_LOSS = 50;
/** Later moves may be inaccurate, but not a mistake: that would give the advantage back. */
export const LATER_MOVE_MAX_LOSS = 100;
/** Only moves that lost at least this much are worth a replay. */
export const MIN_TURNING_LOSS = 100;

export const playerCp = (whiteCp: number, color: Color) => (color === 'w' ? whiteCp : -whiteCp);

/**
 * The moment the game turned: the player's costliest mistake or blunder (an inaccuracy if there is no
 * worse error). Ties go to the earlier move, where the game first slipped. Null for a clean game.
 */
export function turningPoint(moves: MoveAnalysis[]): MoveAnalysis | null {
  const candidates = moves.filter((m) => m.cpLoss >= MIN_TURNING_LOSS);
  if (!candidates.length) return null;
  return candidates.reduce((best, m) => (m.cpLoss > best.cpLoss || (m.cpLoss === best.cpLoss && m.ply < best.ply) ? m : best));
}

/** Every position in a game worth a replay, in game order. */
export function replayable(moves: MoveAnalysis[]): MoveAnalysis[] {
  return moves.filter((m) => m.cpLoss >= MIN_TURNING_LOSS).sort((a, b) => a.ply - b.ply);
}

export type MoveJudgement =
  /** The same move as in the game: the tutor asks for something else. */
  | 'game-move'
  /** Holds the position: the replay goes on. */
  | 'holds'
  /** Holds, but a little loose (an inaccuracy after the first move). */
  | 'loose'
  /** Gives the advantage away: take it back and look again. */
  | 'fails';

export function judgeReplayMove(params: { isFirst: boolean; playedUci: string; gameUci: string; cpLoss: number }): MoveJudgement {
  const { isFirst, playedUci, gameUci, cpLoss } = params;
  if (isFirst && playedUci === gameUci) return 'game-move';
  const max = isFirst ? FIRST_MOVE_MAX_LOSS : LATER_MOVE_MAX_LOSS;
  if (cpLoss > max) return 'fails';
  return cpLoss > FIRST_MOVE_MAX_LOSS ? 'loose' : 'holds';
}

/**
 * 3 stars: found the better move first time with no help and never had to take a move back.
 * 2 stars: one take-back or one hint. 1 star: anything more, or the answer was shown.
 */
export function replayStars(r: { takeBacks: number; hints: number; shown: boolean }): 1 | 2 | 3 {
  if (r.shown) return 1;
  const help = r.takeBacks + r.hints;
  if (help === 0) return 3;
  if (help === 1) return 2;
  return 1;
}

/**
 * What happened in the real game at the point the replay ends: the eval after your move at the same
 * move number (or the last one the game reached). From the player's point of view.
 */
export function gameEvalAt(moves: MoveAnalysis[], ply: number, color: Color): { ply: number; cp: number } | null {
  const mine = moves.filter((m) => m.color === color).sort((a, b) => a.ply - b.ply);
  if (!mine.length) return null;
  const at = [...mine].reverse().find((m) => m.ply <= ply) ?? mine[0]!;
  return { ply: at.ply, cp: playerCp(at.evalAfterWhite, color) };
}

/** A question the tutor asks before you move, matched to the kind of mistake made in the game. */
export const REPLAY_QUESTION: Record<WeaknessTag, string> = {
  hanging_piece: 'Before you touch a piece: which of your pieces is undefended, and what can your opponent take next move?',
  missed_tactic: 'Look for checks, captures and threats. Is there something forcing here for you, or for your opponent?',
  king_safety: 'How safe is each king? Count the attackers near yours before you decide.',
  endgame_technique: 'In the endgame every tempo counts. Where does your king belong, and which pawn is closest to promoting?',
  opening_phase: 'Which of your pieces are still at home? What does the position need: development, the centre, or castling?',
};

export const GENERIC_QUESTION = 'What did your opponent threaten with their last move? Answer that first, then look for your best move.';

export function tutorQuestion(m: MoveAnalysis): string {
  const t = m.tags[0];
  return t ? REPLAY_QUESTION[t] : GENERIC_QUESTION;
}

/** Move label in the game's numbering: "18." for White, "18…" for Black. */
export function moveNo(ply: number): string {
  return `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '…'}`;
}

/** Points for the "two timelines" chart: eval after each of your moves, player's POV, in pawns, clamped. */
export const CHART_CLAMP = 6;
export function chartPoint(ply: number, whiteCp: number, color: Color): { ply: number; v: number } {
  const v = playerCp(whiteCp, color) / 100;
  return { ply, v: Math.max(-CHART_CLAMP, Math.min(CHART_CLAMP, v)) };
}
