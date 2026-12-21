import { db } from '../db/db';
import { puzzlesFromAnalyses, type Puzzle } from './srs';

/** Adds a puzzle for every stored mistake that does not have one yet. Keeps existing scheduling state. */
export async function syncPuzzles(now = Date.now()): Promise<Puzzle[]> {
  const [analyses, existing] = await Promise.all([db.analyses.toArray(), db.puzzles.toArray()]);
  const fresh = puzzlesFromAnalyses(analyses, new Set(existing.map((p) => p.id)), now);
  if (fresh.length) await db.puzzles.bulkPut(fresh);
  return [...existing, ...fresh];
}
