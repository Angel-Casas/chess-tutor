import Dexie, { type EntityTable } from 'dexie';
import type { Color } from 'chess.js';
import type { MoveAnalysis } from '../coach/types';
import type { Puzzle } from '../drills/srs';
import type { RepLine } from '../repertoire/repertoire';

export interface GameRecord {
  id: string;
  createdAt: number;
  pgn: string;
  uciMoves: string[];
  sanMoves: string[];
  result: string;
  playerColor: Color;
  engineLevel: string;
  opening?: { eco: string; name: string };
  /** Where the game came from; undefined = played in this app. */
  source?: 'lichess' | 'chesscom';
  url?: string;
}

export interface AnalysisRecord {
  gameId: string;
  createdAt: number;
  moves: MoveAnalysis[];
  accuracy: number;
  keyMomentPlies: number[];
}

export interface ExplanationRecord {
  key: string;
  createdAt: number;
  value: unknown;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

export class TutorDB extends Dexie {
  games!: EntityTable<GameRecord, 'id'>;
  analyses!: EntityTable<AnalysisRecord, 'gameId'>;
  explanations!: EntityTable<ExplanationRecord, 'key'>;
  settings!: EntityTable<SettingRecord, 'key'>;
  puzzles!: EntityTable<Puzzle, 'id'>;
  repertoire!: EntityTable<RepLine, 'id'>;

  constructor() {
    super('chess-tutor');
    this.version(1).stores({
      games: 'id, createdAt',
      analyses: 'gameId, createdAt',
      explanations: 'key, createdAt',
      settings: 'key',
    });
    // v2: puzzles generated from the player's own mistakes (spaced repetition).
    this.version(2).stores({
      puzzles: 'id, due, gameId',
    });
    // v3: opening repertoire lines (spaced repetition per line).
    this.version(3).stores({
      repertoire: 'id, color, due',
    });
  }
}

export const db = new TutorDB();

export const explanationCache = {
  async get(key: string) {
    return (await db.explanations.get(key))?.value;
  },
  async set(key: string, value: unknown) {
    await db.explanations.put({ key, value, createdAt: Date.now() });
  },
};
