import { Chess, type Color, type Move, type PieceSymbol } from 'chess.js';

export type Phase = 'opening' | 'middlegame' | 'endgame';

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function tryMove(fen: string, move: string | { from: string; to: string; promotion?: string }): Move | null {
  try {
    const c = new Chess(fen);
    return c.move(move);
  } catch {
    return null;
  }
}

export function uciToMove(fen: string, uci: string): Move | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  return tryMove(fen, { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export function uciToSan(fen: string, uci: string): string | null {
  return uciToMove(fen, uci)?.san ?? null;
}

/** Converts a UCI principal variation to SAN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: string[], max = 8): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out;
}

/** Plays a UCI line and returns the Move objects actually played. */
export function playUciLine(fen: string, pv: string[], max = 8): Move[] {
  const c = new Chess(fen);
  const out: Move[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      out.push(c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
    } catch {
      break;
    }
  }
  return out;
}

/** Material (in pawns) for each colour. */
export function material(fen: string): { w: number; b: number; nonPawn: number; queens: number; minorMajor: number } {
  const board = fen.split(' ')[0] ?? '';
  let w = 0;
  let b = 0;
  let nonPawn = 0;
  let queens = 0;
  let minorMajor = 0;
  for (const ch of board) {
    const lower = ch.toLowerCase() as PieceSymbol;
    if (!(lower in PIECE_VALUE)) continue;
    const v = PIECE_VALUE[lower];
    if (ch === lower) b += v;
    else w += v;
    if (lower !== 'p' && lower !== 'k') {
      nonPawn += v;
      minorMajor++;
    }
    if (lower === 'q') queens++;
  }
  return { w, b, nonPawn, queens, minorMajor };
}

export function materialFor(fen: string, color: Color): number {
  const m = material(fen);
  return color === 'w' ? m.w - m.b : m.b - m.w;
}

/** Game phase from a FEN and the ply number (0-based count of moves already played). */
export function detectPhase(fen: string, ply: number): Phase {
  const m = material(fen);
  if (m.nonPawn <= 26 || (m.queens === 0 && m.minorMajor <= 6)) return 'endgame';
  if (ply <= 20) return 'opening';
  return 'middlegame';
}

export function sideToMove(fen: string): Color {
  return (fen.split(' ')[1] as Color) ?? 'w';
}

/** Plays a SAN line and returns the Move objects, stopping at the first illegal one. */
export function playSanLine(fen: string, sans: string[]): Move[] {
  const c = new Chess(fen);
  const out: Move[] = [];
  for (const san of sans) {
    try {
      out.push(c.move(san));
    } catch {
      break;
    }
  }
  return out;
}
