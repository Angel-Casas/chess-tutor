import { Chess, type Color } from 'chess.js';
import type { EngineClient } from '../engine/engine';
import type { AnalysisResult } from '../engine/uci';
import { accuracyFromCpLoss, isError } from './classify';
import { buildMoveAnalysis, REVIEW_DEPTH } from './analyze';
import type { MoveAnalysis } from './types';

export interface GameReview {
  moves: MoveAnalysis[]; // the player's moves only
  accuracy: number;
  keyMoments: MoveAnalysis[];
}

/**
 * Runs every position of the game through the engine once and analyzes the player's moves.
 * Position i+1's analysis doubles as the "after" analysis of move i.
 */
export async function reviewGame(
  engine: EngineClient,
  pgnOrMoves: { startFen?: string; uciMoves: string[] },
  playerColor: Color,
  onProgress?: (done: number, total: number) => void,
  depth = REVIEW_DEPTH,
): Promise<GameReview> {
  const c = new Chess(pgnOrMoves.startFen);
  const fens: string[] = [c.fen()];
  for (const uci of pgnOrMoves.uciMoves) {
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    fens.push(c.fen());
  }
  const startColor: Color = (fens[0]!.split(' ')[1] as Color) ?? 'w';
  const isPlayerPly = (ply: number) => (ply % 2 === 0 ? startColor : startColor === 'w' ? 'b' : 'w') === playerColor;

  // Positions we need: before each player move (multipv 3) and after it (multipv 1).
  const needed = new Map<number, number>(); // fen index -> multipv
  pgnOrMoves.uciMoves.forEach((_, ply) => {
    if (!isPlayerPly(ply)) return;
    needed.set(ply, 3);
    if (!needed.has(ply + 1)) needed.set(ply + 1, 1);
  });
  const results = new Map<number, AnalysisResult>();
  const order = [...needed.keys()].sort((a, b) => a - b);
  let done = 0;
  for (const idx of order) {
    const fen = fens[idx]!;
    const probe = new Chess(fen);
    if (probe.isGameOver()) {
      results.set(idx, { lines: [], bestmove: null });
    } else {
      results.set(idx, await engine.analyze(fen, { depth, multipv: needed.get(idx) }));
    }
    onProgress?.(++done, order.length);
  }

  const moves: MoveAnalysis[] = [];
  pgnOrMoves.uciMoves.forEach((uci, ply) => {
    if (!isPlayerPly(ply)) return;
    const before = results.get(ply);
    if (!before) return;
    const a = buildMoveAnalysis({ ply, fenBefore: fens[ply]!, playedUci: uci, before, after: results.get(ply + 1) ?? null });
    if (a) moves.push(a);
  });

  return { moves, accuracy: accuracyFromCpLoss(moves.map((m) => m.cpLoss)), keyMoments: pickKeyMoments(moves) };
}

/** Up to 6 biggest errors (mistakes / blunders first, then inaccuracies), in game order. */
export function pickKeyMoments(moves: MoveAnalysis[], max = 6): MoveAnalysis[] {
  const ranked = [...moves]
    .filter((m) => isError(m.verdict) || m.verdict === 'inaccuracy')
    .sort((a, b) => b.cpLoss - a.cpLoss)
    .slice(0, max);
  return ranked.sort((a, b) => a.ply - b.ply);
}
