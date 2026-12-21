/**
 * Where the panel's cases come from:
 *  - "yours": a move you got wrong in an analysed game. One tutor defends the move you played,
 *    the other the engine's choice. All the numbers are already in the saved analysis.
 *  - "classic": the position at the end of a named opening line, with two of the engine's
 *    top moves picked by pickPair.
 */
import { Chess } from 'chess.js';
import { db } from '../db/db';
import { getEngine } from '../engine/engine';
import { scoreToCp } from '../engine/uci';
import { pvToSan, uciToMove } from '../game/chessUtil';
import { OPENINGS } from '../game/openings';
import type { MoveAnalysis } from '../coach/types';
import { pickPair, shuffled, type Candidate, type PanelCase } from './debate';

const PANEL_DEPTH = 14;

/** Mover's-POV cp from a White-POV eval. */
const moverCp = (whiteCp: number, color: 'w' | 'b') => (color === 'w' ? whiteCp : -whiteCp);

export function caseFromMistake(gameId: string, m: MoveAnalysis, opponent: string, coin: number): PanelCase | null {
  if (m.uci === m.bestUci || !m.bestLineSan.length) return null;
  const bestCp = moverCp(m.evalBeforeWhite, m.color);
  const playedCp = moverCp(m.evalAfterWhite, m.color);
  const best: Candidate = { san: m.bestSan, uci: m.bestUci, lineSan: m.bestLineSan, cp: bestCp };
  const played: Candidate = { san: m.san, uci: m.uci, lineSan: [m.san, ...m.replyLineSan], cp: playedCp };
  const pair = shuffled([best, played], coin);
  const moveNo = Math.floor(m.ply / 2) + 1;
  return {
    id: `yours|${gameId}|${m.ply}`,
    source: 'yours',
    title: `Your move ${moveNo}${m.color === 'w' ? '.' : '...'}${m.san} is on trial`,
    subtitle: `From your game against ${opponent}. You played one of these two moves.`,
    fen: m.fenBefore,
    candidates: pair,
    playedIndex: pair[0] === played ? 0 : 1,
  };
}

/** Every mistake or blunder (yours, not the opponent's) from your analysed games, newest first. */
export async function casesFromYourGames(skip: Set<string>): Promise<PanelCase[]> {
  const [games, analyses] = await Promise.all([db.games.toArray(), db.analyses.toArray()]);
  const byId = new Map(games.map((g) => [g.id, g]));
  const out: PanelCase[] = [];
  for (const a of [...analyses].sort((x, y) => y.createdAt - x.createdAt)) {
    const g = byId.get(a.gameId);
    if (!g) continue;
    for (const m of a.moves) {
      if (m.color !== g.playerColor) continue;
      if (m.verdict !== 'mistake' && m.verdict !== 'blunder' && m.verdict !== 'inaccuracy') continue;
      const c = caseFromMistake(g.id, m, g.engineLevel, Math.random());
      if (c && !skip.has(c.id)) out.push(c);
    }
  }
  return out;
}

/** Openings long enough to have a real middlegame decision at the end. */
export function classicOpenings() {
  return OPENINGS.filter((o) => o.moves.length >= 6);
}

export async function classicCase(index: number, coin: number): Promise<PanelCase | null> {
  const list = classicOpenings();
  const o = list[index % list.length];
  if (!o) return null;
  const chess = new Chess();
  try {
    for (const san of o.moves) chess.move(san);
  } catch {
    return null;
  }
  const fen = chess.fen();
  const res = await getEngine().analyze(fen, { depth: PANEL_DEPTH, multipv: 4 });
  const cands: Candidate[] = [];
  for (const l of res.lines) {
    const uci = l.pv[0];
    const m = uci ? uciToMove(fen, uci) : null;
    if (m && uci) cands.push({ san: m.san, uci, lineSan: pvToSan(fen, l.pv, 7), cp: scoreToCp(l.score) });
  }
  const pair = pickPair(cands);
  if (!pair) return null;
  const toMove = chess.turn() === 'w' ? 'White' : 'Black';
  return {
    id: `classic|${o.eco}|${o.name}`,
    source: 'classic',
    title: `${o.name}: ${toMove} to move`,
    subtitle: `${o.eco} · after ${o.moves.length % 2 === 0 ? o.moves.length / 2 : Math.ceil(o.moves.length / 2)} moves of book. Two tutors, two plans.`,
    fen,
    candidates: shuffled(pair, coin),
  };
}
