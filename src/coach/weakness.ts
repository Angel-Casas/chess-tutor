import type { Phase } from '../game/chessUtil';
import type { MoveAnalysis, WeaknessTag } from './types';

export interface WeaknessStat {
  tag: WeaknessTag;
  count: number;
  totalCpLoss: number;
  games: number;
  /** Example positions (most recent first) for later drills. */
  examples: { fen: string; san: string; bestSan: string }[];
}

export interface WeaknessProfile {
  top: WeaknessStat[];
  all: WeaknessStat[];
  byPhase: Record<Phase, number>;
  gamesAnalyzed: number;
  movesAnalyzed: number;
}

/**
 * Aggregates tagged mistakes over every analyzed game. Ranked by number of occurrences,
 * ties broken by total centipawns lost. Pure.
 */
export function buildWeaknessProfile(games: { moves: MoveAnalysis[] }[], topN = 3): WeaknessProfile {
  const stats = new Map<WeaknessTag, WeaknessStat>();
  const byPhase: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  let movesAnalyzed = 0;
  // newest games last in input; iterate from newest so examples are most recent first
  for (let gi = games.length - 1; gi >= 0; gi--) {
    const seenInGame = new Set<WeaknessTag>();
    for (const m of games[gi]!.moves) {
      movesAnalyzed++;
      if (m.tags.length > 0) byPhase[m.phase]++;
      for (const tag of m.tags) {
        let s = stats.get(tag);
        if (!s) {
          s = { tag, count: 0, totalCpLoss: 0, games: 0, examples: [] };
          stats.set(tag, s);
        }
        s.count++;
        s.totalCpLoss += m.cpLoss;
        if (!seenInGame.has(tag)) {
          s.games++;
          seenInGame.add(tag);
        }
        if (s.examples.length < 5) s.examples.push({ fen: m.fenBefore, san: m.san, bestSan: m.bestSan });
      }
    }
  }
  const all = [...stats.values()].sort((a, b) => b.count - a.count || b.totalCpLoss - a.totalCpLoss);
  return { top: all.slice(0, topN), all, byPhase, gamesAnalyzed: games.length, movesAnalyzed };
}
