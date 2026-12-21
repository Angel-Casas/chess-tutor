/** Pure helpers for parsing Stockfish UCI output. No DOM / worker access. */

export interface Score {
  /** Centipawns from the side-to-move's point of view (undefined when mate). */
  cp?: number;
  /** Mate in N from the side-to-move's view; negative = getting mated. */
  mate?: number;
}

export interface PvLine {
  multipv: number;
  depth: number;
  score: Score;
  /** Moves in UCI notation, e.g. "e2e4". */
  pv: string[];
}

export interface AnalysisResult {
  /** Lines sorted by multipv rank (1 = best). Scores are from side-to-move view. */
  lines: PvLine[];
  bestmove: string | null;
}

const INFO_RE = /^info\b/;

export function parseInfoLine(line: string): PvLine | null {
  if (!INFO_RE.test(line) || !line.includes(' pv ') || !line.includes(' score ')) return null;
  const tokens = line.trim().split(/\s+/);
  let depth = 0;
  let multipv = 1;
  const score: Score = {};
  let pv: string[] = [];
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'depth') depth = Number(tokens[++i]);
    else if (t === 'multipv') multipv = Number(tokens[++i]);
    else if (t === 'score') {
      const kind = tokens[++i];
      const val = Number(tokens[++i]);
      if (kind === 'cp') score.cp = val;
      else if (kind === 'mate') score.mate = val;
      // skip optional lowerbound / upperbound markers
      if (tokens[i + 1] === 'lowerbound' || tokens[i + 1] === 'upperbound') i++;
    } else if (t === 'pv') {
      pv = tokens.slice(i + 1);
      break;
    }
  }
  if (pv.length === 0) return null;
  return { multipv, depth, score, pv };
}

export function parseBestMove(line: string): string | null | undefined {
  const m = /^bestmove\s+(\S+)/.exec(line.trim());
  if (!m) return undefined;
  return m[1] === '(none)' ? null : (m[1] ?? null);
}

export const MATE_CP = 10_000;

/** Converts a score to a single centipawn number (mate mapped to ±MATE_CP, closer mates larger). */
export function scoreToCp(score: Score): number {
  if (score.mate !== undefined) {
    if (score.mate === 0) return -MATE_CP; // side to move is mated
    return score.mate > 0 ? MATE_CP - score.mate : -MATE_CP - score.mate;
  }
  return score.cp ?? 0;
}

/** Human-friendly eval string from White's point of view. */
export function formatEval(whiteCp: number): string {
  if (Math.abs(whiteCp) >= MATE_CP - 500) {
    const n = MATE_CP - Math.abs(whiteCp);
    return `${whiteCp > 0 ? '' : '-'}M${Math.max(n, 0)}`;
  }
  const p = whiteCp / 100;
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}`;
}
