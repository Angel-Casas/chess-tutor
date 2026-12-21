import type { Color } from 'chess.js';
import type { Phase } from '../game/chessUtil';
import type { Verdict } from './classify';

export type WeaknessTag =
  | 'hanging_piece'
  | 'missed_tactic'
  | 'king_safety'
  | 'endgame_technique'
  | 'opening_phase';

export const TAG_LABEL: Record<WeaknessTag, string> = {
  hanging_piece: 'Hanging pieces',
  missed_tactic: 'Missed tactics',
  king_safety: 'King safety',
  endgame_technique: 'Endgame technique',
  opening_phase: 'Opening phase',
};

export const TAG_ADVICE: Record<WeaknessTag, string> = {
  hanging_piece: 'Before each move, ask: what can my opponent capture now? Check every piece you just left.',
  missed_tactic: 'On every move, scan checks, captures and threats for yourself first, then for your opponent.',
  king_safety: 'Avoid pushing the pawns in front of your castled king and count attackers near your king.',
  endgame_technique: 'Activate your king early in endgames and push passed pawns with support.',
  opening_phase: 'Develop knights and bishops, castle early, and avoid moving the same piece twice.',
};

export interface Alternative {
  san: string;
  uci: string;
  /** Eval in centipawns from the mover's point of view. */
  cp: number;
}

export interface MoveAnalysis {
  ply: number; // 0-based index of the move in the game
  color: Color;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  bestSan: string;
  bestUci: string;
  /** Best engine line from fenBefore, SAN. */
  bestLineSan: string[];
  /** Engine refutation from fenAfter, SAN. */
  replyLineSan: string[];
  alternatives: Alternative[];
  /** Evals from White's point of view in centipawns. */
  evalBeforeWhite: number;
  evalAfterWhite: number;
  cpLoss: number;
  verdict: Verdict;
  phase: Phase;
  tags: WeaknessTag[];
}
