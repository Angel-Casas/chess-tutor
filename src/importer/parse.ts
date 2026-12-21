/**
 * Turns Lichess / Chess.com API game objects into local GameRecords. Pure and unit-tested.
 * Only standard chess from the normal starting position is imported.
 */
import { Chess, type Color } from 'chess.js';
import type { GameRecord } from '../db/db';
import { identifyOpening } from '../game/openings';

export type ImportSource = 'lichess' | 'chesscom';

export const MIN_PLIES = 8;
const START_FEN = new Chess().fen();

/** Subset of a Lichess ndjson game (GET /api/games/user/{username}, pgnInJson=true). */
export interface LichessGame {
  id: string;
  variant?: string;
  speed?: string;
  createdAt?: number;
  lastMoveAt?: number;
  initialFen?: string;
  players?: Record<'white' | 'black', { user?: { name?: string; id?: string }; rating?: number; aiLevel?: number }>;
  winner?: 'white' | 'black';
  status?: string;
  moves?: string;
  pgn?: string;
}

/** Subset of a Chess.com monthly-archive game (GET /pub/player/{username}/games/{YYYY}/{MM}). */
export interface ChessComGame {
  url?: string;
  uuid?: string;
  pgn?: string;
  rules?: string;
  time_class?: string;
  end_time?: number;
  initial_setup?: string;
  white?: { username?: string; rating?: number; result?: string };
  black?: { username?: string; rating?: number; result?: string };
}

const same = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

/** Replays SAN moves; returns null if any move is illegal. */
export function replaySan(sans: string[]): { uci: string[]; san: string[]; pgn: string } | null {
  const c = new Chess();
  const uci: string[] = [];
  try {
    for (const s of sans) {
      const m = c.move(s);
      uci.push(`${m.from}${m.to}${m.promotion ?? ''}`);
    }
  } catch {
    return null;
  }
  return { uci, san: c.history(), pgn: c.pgn() };
}

/** Parses a PGN (comments and clock annotations allowed) into SAN moves; null if unreadable. */
export function sanFromPgn(pgn: string): string[] | null {
  const c = new Chess();
  try {
    c.loadPgn(pgn);
  } catch {
    return null;
  }
  return c.history();
}

function build(params: {
  id: string;
  source: ImportSource;
  username: string;
  whiteName?: string;
  blackName?: string;
  whiteRating?: number;
  blackRating?: number;
  result: string;
  sans: string[];
  pgn: string;
  playedAt: number;
  speed?: string;
  url?: string;
}): GameRecord | null {
  const { username } = params;
  let playerColor: Color;
  if (same(params.whiteName, username)) playerColor = 'w';
  else if (same(params.blackName, username)) playerColor = 'b';
  else return null;
  if (params.sans.length < MIN_PLIES) return null;
  const replay = replaySan(params.sans);
  if (!replay) return null;
  const opp = playerColor === 'w' ? params.blackName : params.whiteName;
  const oppRating = playerColor === 'w' ? params.blackRating : params.whiteRating;
  const opening = identifyOpening(replay.san);
  const site = params.source === 'lichess' ? 'Lichess' : 'Chess.com';
  return {
    id: params.id,
    createdAt: params.playedAt,
    pgn: params.pgn,
    uciMoves: replay.uci,
    sanMoves: replay.san,
    result: params.result,
    playerColor,
    engineLevel: `${opp ?? 'Anonymous'}${oppRating ? ` (${oppRating})` : ''} · ${site}${params.speed ? ` ${params.speed}` : ''}`,
    opening: opening ? { eco: opening.eco, name: opening.name } : undefined,
    source: params.source,
    url: params.url,
  };
}

export function fromLichess(g: LichessGame, username: string): GameRecord | null {
  if ((g.variant && g.variant !== 'standard') || (g.initialFen && g.initialFen !== START_FEN)) return null;
  const sans = g.moves ? g.moves.trim().split(/\s+/) : g.pgn ? sanFromPgn(g.pgn) : null;
  if (!sans) return null;
  const result = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : g.status === 'started' ? '*' : '1/2-1/2';
  if (result === '*') return null;
  return build({
    id: `li_${g.id}`,
    source: 'lichess',
    username,
    whiteName: g.players?.white.user?.name ?? (g.players?.white.aiLevel ? `Stockfish level ${g.players.white.aiLevel}` : undefined),
    blackName: g.players?.black.user?.name ?? (g.players?.black.aiLevel ? `Stockfish level ${g.players.black.aiLevel}` : undefined),
    whiteRating: g.players?.white.rating,
    blackRating: g.players?.black.rating,
    result,
    sans,
    pgn: g.pgn ?? '',
    playedAt: g.lastMoveAt ?? g.createdAt ?? Date.now(),
    speed: g.speed,
    url: `https://lichess.org/${g.id}`,
  });
}

export function parseLichessNdjson(text: string, username: string): GameRecord[] {
  const out: GameRecord[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = fromLichess(JSON.parse(line) as LichessGame, username);
      if (rec) out.push(rec);
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}

const CHESSCOM_DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

export function fromChessCom(g: ChessComGame, username: string): GameRecord | null {
  if (g.rules && g.rules !== 'chess') return null;
  if (g.initial_setup && g.initial_setup !== START_FEN) return null;
  if (!g.pgn || !(g.uuid || g.url)) return null;
  const sans = sanFromPgn(g.pgn);
  if (!sans) return null;
  const w = g.white?.result;
  const b = g.black?.result;
  const result = w === 'win' ? '1-0' : b === 'win' ? '0-1' : CHESSCOM_DRAWS.has(w ?? '') || CHESSCOM_DRAWS.has(b ?? '') ? '1/2-1/2' : '*';
  if (result === '*') return null;
  return build({
    id: `cc_${g.uuid ?? g.url}`,
    source: 'chesscom',
    username,
    whiteName: g.white?.username,
    blackName: g.black?.username,
    whiteRating: g.white?.rating,
    blackRating: g.black?.rating,
    result,
    sans,
    pgn: g.pgn,
    playedAt: (g.end_time ?? Date.now() / 1000) * 1000,
    speed: g.time_class,
    url: g.url,
  });
}
