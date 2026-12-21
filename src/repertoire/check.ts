/** Engine checks for repertoire building. The engine, not the LLM, judges every prepared move. */
import { getEngine } from '../engine/engine';
import { buildMoveAnalysis, COACH_DEPTH } from '../coach/analyze';
import { scoreToCp } from '../engine/uci';
import { tryMove, uciToMove } from '../game/chessUtil';
import type { MoveCheck } from './repertoire';

export interface Suggestion {
  san: string;
  /** Eval for the side to move, centipawns. */
  cp: number;
}

/** Engine's top moves in a position, for the builder's suggestions. */
export async function topMoves(fen: string, n = 3): Promise<Suggestion[]> {
  const res = await getEngine().analyze(fen, { depth: COACH_DEPTH, multipv: n });
  const out: Suggestion[] = [];
  for (const l of res.lines) {
    const uci = l.pv[0];
    const m = uci ? uciToMove(fen, uci) : null;
    if (m) out.push({ san: m.san, cp: scoreToCp(l.score) });
  }
  return out;
}

/** Classifies one prepared move like the live coach does (centipawn loss vs the engine's best). */
export async function checkMove(ply: number, fenBefore: string, san: string): Promise<MoveCheck | null> {
  const engine = getEngine();
  const m = tryMove(fenBefore, san);
  if (!m) return null;
  const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
  const after = m.after;
  const before = await engine.analyze(fenBefore, { depth: COACH_DEPTH, multipv: 3 });
  const needAfter = !before.lines.some((l) => l.pv[0] === uci);
  const afterRes = needAfter ? await engine.analyze(after, { depth: COACH_DEPTH }) : null;
  const a = buildMoveAnalysis({ ply, fenBefore, playedUci: uci, before, after: afterRes });
  if (!a) return null;
  return { ply, san: a.san, verdict: a.verdict, cpLoss: a.cpLoss, bestSan: a.bestSan };
}
