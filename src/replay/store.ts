/**
 * Results of "Second chance" replays. Kept in their own small IndexedDB database so this feature
 * never needs a schema change in the main one.
 */
import Dexie, { type EntityTable } from 'dexie';

export interface ReplayResult {
  /** `${gameId}:${ply}` */
  id: string;
  gameId: string;
  /** Ply of the turning-point move in the game. */
  ply: number;
  /** Best result so far. */
  stars: 1 | 2 | 3;
  attempts: number;
  lastPlayedAt: number;
  /** Your eval at the end of the best replay vs. the game at the same point (player's POV, centipawns). */
  replayCp: number;
  gameCp: number;
  /** The SAN of your better path, starting with the turning-point move. */
  line: string[];
}

class ReplayDB extends Dexie {
  results!: EntityTable<ReplayResult, 'id'>;
  constructor() {
    super('chess-tutor-replays');
    this.version(1).stores({ results: 'id, gameId, lastPlayedAt' });
  }
}

let db: ReplayDB | null = null;
const getDb = () => (db ??= new ReplayDB());

export const replayId = (gameId: string, ply: number) => `${gameId}:${ply}`;

export async function replayResults(gameId?: string): Promise<ReplayResult[]> {
  const t = getDb().results;
  return gameId ? t.where('gameId').equals(gameId).toArray() : t.toArray();
}

/** Saves a finished replay, keeping the best stars and counting attempts. */
export async function saveReplay(r: Omit<ReplayResult, 'id' | 'attempts' | 'lastPlayedAt'>): Promise<ReplayResult> {
  const id = replayId(r.gameId, r.ply);
  const prev = await getDb().results.get(id);
  const better = !prev || r.stars > prev.stars || (r.stars === prev.stars && r.replayCp >= prev.replayCp);
  const rec: ReplayResult = {
    ...(better ? r : prev!),
    id,
    attempts: (prev?.attempts ?? 0) + 1,
    lastPlayedAt: Date.now(),
  };
  await getDb().results.put(rec);
  return rec;
}
