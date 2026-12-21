/** Network fetchers for the public Lichess and Chess.com game APIs (no account or key needed). */
import type { GameRecord } from '../db/db';
import { fromChessCom, parseLichessNdjson, type ChessComGame, type ImportSource } from './parse';

export class ImportError extends Error {}

async function getOk(url: string, init?: RequestInit): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ImportError('You are offline. Importing needs a connection.');
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new ImportError(`Network error: ${(e as Error).message}`);
  }
  if (res.status === 404) throw new ImportError('User not found, or no public games.');
  if (res.status === 429) throw new ImportError('Too many requests. Wait a minute and try again.');
  if (!res.ok) throw new ImportError(`Request failed (${res.status}).`);
  return res;
}

/** Most recent `max` standard games of a Lichess user. */
export async function fetchLichess(username: string, max: number, signal?: AbortSignal): Promise<GameRecord[]> {
  const params = new URLSearchParams({
    max: String(max),
    pgnInJson: 'true',
    perfType: 'bullet,blitz,rapid,classical,correspondence',
    clocks: 'false',
    evals: 'false',
  });
  const res = await getOk(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}`, {
    headers: { Accept: 'application/x-ndjson' },
    signal,
  });
  return parseLichessNdjson(await res.text(), username);
}

/** Most recent `max` standard games of a Chess.com user, walking monthly archives newest first. */
export async function fetchChessCom(username: string, max: number, signal?: AbortSignal): Promise<GameRecord[]> {
  const user = encodeURIComponent(username.toLowerCase());
  const archives = (await (await getOk(`https://api.chess.com/pub/player/${user}/games/archives`, { signal })).json()) as {
    archives?: string[];
  };
  const months = [...(archives.archives ?? [])].reverse();
  const out: GameRecord[] = [];
  for (const month of months.slice(0, 24)) {
    if (out.length >= max) break;
    const data = (await (await getOk(month, { signal })).json()) as { games?: ChessComGame[] };
    const games = [...(data.games ?? [])].reverse(); // newest first
    for (const g of games) {
      const rec = fromChessCom(g, username);
      if (rec) out.push(rec);
      if (out.length >= max) break;
    }
  }
  return out;
}

export function fetchGames(source: ImportSource, username: string, max: number, signal?: AbortSignal) {
  return source === 'lichess' ? fetchLichess(username, max, signal) : fetchChessCom(username, max, signal);
}
