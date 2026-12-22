/**
 * The ten opponents in Play. Each one is Stockfish looking a few moves ahead, choosing among its
 * candidate moves with a set amount of looseness (`temp`) and a taste of its own (`style`).
 *
 * Ratings come from matches played with scripts/rate-opponents.ts, anchored to Stockfish's own UCI_Elo
 * scale from 1320 upward. They are estimates of engine-against-engine strength, not of a human rating.
 */
import { Chess, type Move } from 'chess.js';
import type { EngineClient } from '../engine/engine';
import { MATE_CP, scoreToCp } from '../engine/uci';
import { pickBookMove } from '../game/book';
import { PIECE_VALUE, uciToMove } from '../game/chessUtil';

export type OpponentId = 'pip' | 'juno' | 'otto' | 'mabel' | 'rafa' | 'ingrid' | 'teodor' | 'selma' | 'viktor' | 'engine';
export type Style = 'none' | 'pawns' | 'queen' | 'traps' | 'attack' | 'trades' | 'sacrifice' | 'quiet';

export interface Opponent {
  id: OpponentId;
  name: string;
  rating: number;
  /** One line under the name; it has to match what `style` really does. */
  line: string;
  piece: 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
  style: Style;
  /** Search depth, how many candidate moves it considers, and how loosely it picks (centipawns). */
  depth: number;
  width: number;
  temp: number;
  /** Follows the opening book for this many plies. */
  book: number;
}

export const OPPONENTS: readonly Opponent[] = [
  { id: 'pip', name: 'Pip', rating: 250, line: 'Moves fast and forgets to look back', piece: 'P', style: 'none', depth: 2, width: 40, temp: 290, book: 2 },
  { id: 'juno', name: 'Juno', rating: 500, line: 'Grabs every pawn in sight', piece: 'P', style: 'pawns', depth: 3, width: 40, temp: 230, book: 2 },
  { id: 'otto', name: 'Otto', rating: 750, line: 'Brings the queen out far too early', piece: 'N', style: 'queen', depth: 4, width: 30, temp: 165, book: 3 },
  { id: 'mabel', name: 'Mabel', rating: 1000, line: 'Sets traps and hopes you bite', piece: 'N', style: 'traps', depth: 5, width: 24, temp: 128, book: 4 },
  { id: 'rafa', name: 'Rafa', rating: 1250, line: 'Attacks whether it works or not', piece: 'B', style: 'attack', depth: 6, width: 20, temp: 105, book: 6 },
  { id: 'ingrid', name: 'Ingrid', rating: 1500, line: 'Trades everything and waits for the endgame', piece: 'B', style: 'trades', depth: 7, width: 14, temp: 78, book: 6 },
  { id: 'teodor', name: 'Teodor', rating: 1800, line: 'Knows the openings by heart', piece: 'R', style: 'none', depth: 8, width: 10, temp: 72, book: 20 },
  { id: 'selma', name: 'Selma', rating: 2100, line: 'Gives up pieces for an attack', piece: 'R', style: 'sacrifice', depth: 9, width: 8, temp: 64, book: 8 },
  { id: 'viktor', name: 'Viktor', rating: 2400, line: 'Squeezes the smallest advantage', piece: 'Q', style: 'quiet', depth: 10, width: 6, temp: 10, book: 10 },
  { id: 'engine', name: 'The Engine', rating: 3000, line: 'No mercy, no mistakes', piece: 'K', style: 'none', depth: 16, width: 1, temp: 0, book: 0 },
];

export const opponentById = (id: string | undefined): Opponent => OPPONENTS.find((o) => o.id === id) ?? OPPONENTS[2]!;
export const ratingText = (o: Opponent) => (o.id === 'engine' ? '3000+' : String(o.rating));
export const opponentLabel = (o: Opponent) => `${o.name} (${ratingText(o)})`;

type Analyzer = Pick<EngineClient, 'analyze' | 'playMove'>;

export interface Candidate {
  uci: string;
  move: Move;
  /** Centipawns for the side to move. */
  cp: number;
}

const kingDistance = (fen: string, sq: string, color: 'w' | 'b'): number => {
  const c = new Chess(fen);
  const k = c.findPiece({ type: 'k', color })[0];
  if (!k) return 8;
  return Math.max(Math.abs(k.charCodeAt(0) - sq.charCodeAt(0)), Math.abs(Number(k[1]) - Number(sq[1])));
};

/** How much this style likes a move, in centipawns, on top of what the engine thinks of it. */
export function styleBonus(style: Style, m: Move, ply: number): number {
  switch (style) {
    case 'pawns':
      return m.captured === 'p' ? 160 : 0;
    case 'queen':
      return m.piece === 'q' && ply < 24 ? 110 : 0;
    case 'attack': {
      const foe = m.color === 'w' ? 'b' : 'w';
      const closer = m.piece === 'k' ? 0 : kingDistance(m.before, m.from, foe) - kingDistance(m.before, m.to, foe);
      return (m.san.includes('+') ? 60 : 0) + Math.max(0, closer) * 14;
    }
    case 'trades':
      return m.captured && m.captured !== 'p' && Math.abs(PIECE_VALUE[m.captured] - PIECE_VALUE[m.piece]) <= 1 ? 80 : 0;
    case 'sacrifice': {
      const given = PIECE_VALUE[m.piece] - (m.captured ? PIECE_VALUE[m.captured] : 0);
      const foe = m.color === 'w' ? 'b' : 'w';
      return m.piece !== 'k' && given >= 2 && new Chess(m.after).isAttacked(m.to, foe) ? 70 : 0;
    }
    case 'quiet':
      return m.captured || m.san.includes('+') ? 0 : 12;
    default:
      return 0;
  }
}

/** Picks among candidates: better moves are likelier, and `temp` says how much worse a move may be. */
export function pickMove(list: { uci: string; score: number }[], temp: number, rand: () => number = Math.random): string | null {
  if (!list.length) return null;
  const top = Math.max(...list.map((c) => c.score));
  if (temp <= 0) return list.find((c) => c.score === top)!.uci;
  const weights = list.map((c) => Math.exp((c.score - top) / temp));
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return list[i]!.uci;
  }
  return list[0]!.uci;
}

/** Captures that look free or favourable to someone who doesn't look further. */
function temptingCaptures(fen: string): Move[] {
  const c = new Chess(fen);
  const me = c.turn();
  const foe = me === 'w' ? 'b' : 'w';
  return c
    .moves({ verbose: true })
    .filter((m) => m.captured && (PIECE_VALUE[m.captured] >= PIECE_VALUE[m.piece] || !c.isAttacked(m.to, foe)));
}

/** True when the move leaves something to take that costs the taker at least a pawn and a half. */
async function setsTrap(engine: Analyzer, m: Move): Promise<boolean> {
  const bait = temptingCaptures(m.after);
  if (!bait.length) return false;
  const { lines } = await engine.analyze(m.after, { depth: 7, multipv: 8 });
  const best = lines[0];
  if (!best) return false;
  const bestCp = scoreToCp(best.score);
  return bait.some((b) => {
    const l = lines.find((x) => x.pv[0] === `${b.from}${b.to}${b.promotion ?? ''}`);
    return !!l && bestCp - scoreToCp(l.score) >= 150;
  });
}

const TRAP_BONUS = 100;

export async function chooseMove(engine: Analyzer, fen: string, historySan: string[], o: Opponent, rand: () => number = Math.random): Promise<string | null> {
  const book = pickBookMove(historySan, rand, o.book);
  if (book) {
    const m = new Chess(fen).move(book);
    return `${m.from}${m.to}${m.promotion ?? ''}`;
  }
  if (o.id === 'engine') return engine.playMove(fen, { skill: 20 });

  const res = await engine.analyze(fen, { depth: o.depth, multipv: o.width });
  const list: Candidate[] = [];
  for (const l of res.lines) {
    const uci = l.pv[0];
    const move = uci ? uciToMove(fen, uci) : null;
    if (uci && move) list.push({ uci, move, cp: Math.max(-1500, Math.min(1500, scoreToCp(l.score))) });
  }
  if (!list.length) return res.bestmove;
  // From Otto upward nobody misses a checkmate in one.
  const first = res.lines[0]!;
  if (o.rating >= 750 && scoreToCp(first.score) === MATE_CP - 1) return first.pv[0]!;

  const ply = historySan.length;
  const scored = list.map((c) => ({ ...c, score: c.cp + styleBonus(o.style, c.move, ply) }));
  if (o.style === 'traps') {
    for (const c of scored.filter((x) => list[0]!.cp - x.cp <= 90).slice(0, 5)) if (await setsTrap(engine, c.move)) c.score += TRAP_BONUS;
  }
  return pickMove(scored, o.temp, rand);
}
