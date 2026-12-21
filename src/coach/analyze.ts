import type { Color } from 'chess.js';
import type { EngineClient } from '../engine/engine';
import { scoreToCp, type AnalysisResult } from '../engine/uci';
import { detectPhase, pvToSan, uciToMove } from '../game/chessUtil';
import { classifyMove } from './classify';
import { tagMistake } from './tagging';
import type { Alternative, MoveAnalysis } from './types';

export const COACH_DEPTH = 12;
export const REVIEW_DEPTH = 11;

/** Converts a side-to-move score to White's POV. */
export function toWhite(cp: number, stm: Color): number {
  return stm === 'w' ? cp : -cp;
}

export function alternativesFrom(fen: string, res: AnalysisResult): Alternative[] {
  const out: Alternative[] = [];
  for (const l of res.lines) {
    const uci = l.pv[0];
    if (!uci) continue;
    const m = uciToMove(fen, uci);
    if (m) out.push({ san: m.san, uci, cp: scoreToCp(l.score) });
  }
  return out;
}

/**
 * Builds a full MoveAnalysis from an engine analysis of the position before the move
 * (multipv) and of the position after it. Pure apart from the inputs.
 */
export function buildMoveAnalysis(params: {
  ply: number;
  fenBefore: string;
  playedUci: string;
  before: AnalysisResult;
  after: AnalysisResult | null;
}): MoveAnalysis | null {
  const { ply, fenBefore, playedUci, before, after } = params;
  const played = uciToMove(fenBefore, playedUci);
  const bestLine = before.lines[0];
  if (!played || !bestLine) return null;
  const mover = played.color;
  const bestUci = bestLine.pv[0] ?? before.bestmove ?? playedUci;
  const bestCp = scoreToCp(bestLine.score);

  // Played-move eval: from a matching multipv line, else from the after-position analysis.
  const matching = before.lines.find((l) => l.pv[0] === playedUci);
  let playedCp: number;
  if (matching) playedCp = scoreToCp(matching.score);
  else if (played.san.endsWith('#')) playedCp = 10_000 - 1; // we delivered mate
  else if (after?.lines[0]) playedCp = -scoreToCp(after.lines[0].score);
  else playedCp = 0; // no legal reply and no mate: stalemate

  const playedIsBest = playedUci === bestUci;
  const { cpLoss, verdict } = classifyMove(bestCp, playedCp, playedIsBest);
  const replyPv = after?.lines[0]?.pv ?? [];
  const tags = tagMistake({
    fenBefore,
    playedUci,
    bestPv: bestLine.pv,
    replyPv,
    bestCp,
    playedCp,
    verdict,
    ply,
  });

  return {
    ply,
    color: mover,
    san: played.san,
    uci: playedUci,
    fenBefore,
    fenAfter: played.after,
    bestSan: uciToMove(fenBefore, bestUci)?.san ?? played.san,
    bestUci,
    bestLineSan: pvToSan(fenBefore, bestLine.pv, 6),
    replyLineSan: pvToSan(played.after, replyPv, 6),
    alternatives: alternativesFrom(fenBefore, before),
    evalBeforeWhite: toWhite(bestCp, mover),
    evalAfterWhite: toWhite(playedCp, mover),
    cpLoss,
    verdict,
    phase: detectPhase(fenBefore, ply),
    tags,
  };
}

/** Analyzes a single move with the engine (used by the live coach). */
export async function analyzeMove(
  engine: EngineClient,
  ply: number,
  fenBefore: string,
  playedUci: string,
  before?: AnalysisResult,
): Promise<MoveAnalysis | null> {
  const b = before ?? (await engine.analyze(fenBefore, { depth: COACH_DEPTH, multipv: 3 }));
  const played = uciToMove(fenBefore, playedUci);
  if (!played) return null;
  const gameOver = played.san.endsWith('#');
  const after = gameOver ? null : await engine.analyze(played.after, { depth: COACH_DEPTH, multipv: 1 });
  return buildMoveAnalysis({ ply, fenBefore, playedUci, before: b, after });
}
