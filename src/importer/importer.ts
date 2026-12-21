/**
 * Import + background analysis. Imported games are stored like played games and then
 * reviewed by the engine one at a time, so they feed the weakness profile and the drills.
 * State lives at module level so the work continues while the user switches tabs.
 */
import { db, type GameRecord } from '../db/db';
import { getEngine } from '../engine/engine';
import { reviewGame } from '../coach/review';
import { fetchGames } from './sources';
import type { ImportSource } from './parse';

/** Lower than the live coach (12) to keep batch analysis of many games reasonably fast. */
export const IMPORT_DEPTH = 10;

export interface ImportStatus {
  running: boolean;
  message: string;
  queued: number;
  done: number;
  error?: string;
}

let status: ImportStatus = { running: false, message: '', queued: 0, done: 0 };
const listeners = new Set<(s: ImportStatus) => void>();
const set = (patch: Partial<ImportStatus>) => {
  status = { ...status, ...patch };
  for (const l of listeners) l(status);
};
export const getImportStatus = () => status;
export function subscribeImport(fn: (s: ImportStatus) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Splits fetched games into new ones and ones already stored. */
export function dedupe(fetched: GameRecord[], existingIds: Set<string>) {
  const fresh = fetched.filter((g) => !existingIds.has(g.id));
  return { fresh, skipped: fetched.length - fresh.length };
}

export async function importGames(source: ImportSource, username: string, max: number): Promise<void> {
  if (status.running) return;
  set({ running: true, error: undefined, message: `Fetching games for ${username}…`, queued: 0, done: 0 });
  try {
    const fetched = await fetchGames(source, username.trim(), max);
    const existing = new Set((await db.games.toCollection().primaryKeys()) as string[]);
    const { fresh, skipped } = dedupe(fetched, existing);
    if (fresh.length) await db.games.bulkPut(fresh);
    const summary = `Imported ${fresh.length} new game(s)${skipped ? `, ${skipped} already here` : ''}.`;
    set({ message: summary });
    const analyzed = await analyzePending();
    if (!fetched.length) set({ message: 'No standard games found for that user.' });
    else if (analyzed) set({ message: `${summary} ${analyzed} analyzed. Check Weaknesses and Drills.` });
  } catch (e) {
    set({ error: (e as Error).message, message: '' });
  } finally {
    set({ running: false });
  }
}

/** Reviews every stored game that has no analysis yet (imported games, mostly). */
export async function analyzePending(): Promise<number> {
  const [games, analyzed] = await Promise.all([db.games.toArray(), db.analyses.toCollection().primaryKeys()]);
  const have = new Set(analyzed as string[]);
  const todo = games.filter((g) => !have.has(g.id)).sort((a, b) => b.createdAt - a.createdAt);
  set({ queued: todo.length, done: 0 });
  for (const [i, g] of todo.entries()) {
    set({ message: `Analyzing game ${i + 1}/${todo.length} with the engine…` });
    const r = await reviewGame(getEngine(), { uciMoves: g.uciMoves }, g.playerColor, undefined, IMPORT_DEPTH);
    await db.analyses.put({
      gameId: g.id,
      createdAt: Date.now(),
      moves: r.moves,
      accuracy: r.accuracy,
      keyMomentPlies: r.keyMoments.map((k) => k.ply),
    });
    set({ done: i + 1 });
  }
  return todo.length;
}
