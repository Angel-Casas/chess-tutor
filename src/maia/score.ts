/**
 * Ranks engine-idea puzzles by how rarely a human at the player's rating finds the engine's move,
 * using Maia. Scores are stored on the puzzle; Stockfish still decides what the best move is.
 */
import { db } from '../db/db';
import { kindOf, type Puzzle } from '../drills/srs';
import { BOOK_PLIES } from '../game/book';
import { getMaia } from './maia';

const BATCH = 16;

/** Scores idea puzzles that have no estimate for `rating` yet. Returns the updated puzzles. */
export async function scoreIdeaPuzzles(all: Puzzle[], rating: number): Promise<Puzzle[]> {
  const todo = all.filter((p) => kindOf(p) === 'idea' && p.move.ply >= BOOK_PLIES && p.human?.elo !== rating);
  if (!todo.length) return [];
  const maia = await getMaia();
  const updated: Puzzle[] = [];
  for (let i = 0; i < todo.length; i += BATCH) {
    const chunk = todo.slice(i, i + BATCH);
    const preds = await maia.predictMany(chunk.map((p) => ({ fen: p.move.fenBefore, eloSelf: rating, eloOppo: rating })));
    chunk.forEach((p, k) => {
      const pred = preds[k]!;
      const best = pred.moves.find((m) => m.uci === p.move.bestUci);
      if (!pred.moves.length) return;
      updated.push({ ...p, human: { p: best?.p ?? 0, elo: rating, topUci: pred.moves[0]!.uci } });
    });
  }
  if (updated.length) await db.puzzles.bulkPut(updated);
  return updated;
}
