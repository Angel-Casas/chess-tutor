import { db } from '../db/db';
import type { SkillId } from '../coach/lesson';
import { puzzlesFromAnalyses, type Puzzle } from './srs';
import { setPuzzles } from './set';

/**
 * Adds a puzzle for every stored mistake that does not have one yet, and the bundled puzzles for the
 * player's level. Keeps existing scheduling state.
 */
export async function syncPuzzles(skill: SkillId, now = Date.now()): Promise<Puzzle[]> {
  const [analyses, existing] = await Promise.all([db.analyses.toArray(), db.puzzles.toArray()]);
  const ids = new Set(existing.map((p) => p.id));
  const fresh = [...puzzlesFromAnalyses(analyses, ids, now), ...setPuzzles(skill, now).filter((p) => !ids.has(p.id))];
  if (fresh.length) await db.puzzles.bulkPut(fresh);
  // Bundled puzzles from another level stay stored, with their schedule, but out of the way.
  return [...existing, ...fresh].filter((p) => p.kind !== 'set' || p.gameId === `set_${skill}`);
}
