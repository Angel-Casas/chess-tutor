/** Campaign progress: which chapters are open, seals earned, and how a trial is scored. Pure, no DOM. */
import { Chess } from 'chess.js';
import { CHAPTERS, type Chapter, type Trial } from './story';

export interface ChapterProgress {
  /** 1–3 seals, best result so far. */
  seals: number;
  completedAt: number;
}

export interface CampaignProgress {
  chapters: Record<string, ChapterProgress>;
}

export const EMPTY_PROGRESS: CampaignProgress = { chapters: {} };

export type ChapterState = 'done' | 'open' | 'locked';

/** Chapters open in order: the first is open, each next one opens when the previous is done. */
export function chapterState(p: CampaignProgress, id: string): ChapterState {
  if (p.chapters[id]) return 'done';
  const i = CHAPTERS.findIndex((c) => c.id === id);
  if (i <= 0) return 'open';
  return p.chapters[CHAPTERS[i - 1]!.id] ? 'open' : 'locked';
}

/** The chapter to continue with: the first one not done, or null when the journey is complete. */
export function nextChapter(p: CampaignProgress): Chapter | null {
  return CHAPTERS.find((c) => !p.chapters[c.id]) ?? null;
}

export function totalSeals(p: CampaignProgress): number {
  return Object.values(p.chapters).reduce((s, c) => s + c.seals, 0);
}

/** Records a result, keeping the best seals ever earned for the chapter. */
export function recordResult(p: CampaignProgress, id: string, seals: number, now: number): CampaignProgress {
  const prev = p.chapters[id];
  const best = Math.max(seals, prev?.seals ?? 0);
  return { chapters: { ...p.chapters, [id]: { seals: best, completedAt: prev?.completedAt ?? now } } };
}

/**
 * Seals for a finished trial.
 * walk / combo: misses = wrong moves (in walks, only the from-memory pass counts).
 * duel mate: movesUsed against maxMoves. duel survive: a win is 3 seals, a draw 2.
 */
export function sealsFor(trial: Trial, r: { misses?: number; hintsUsed?: number; movesUsed?: number; result?: 'win' | 'draw' }): number {
  if (trial.kind === 'duel') {
    if (trial.goal === 'survive') return r.result === 'win' ? 3 : 2;
    const max = trial.maxMoves ?? 30;
    const used = r.movesUsed ?? max;
    const penalty = (r.hintsUsed ?? 0) > 1 ? 1 : 0;
    return Math.max(1, (used <= Math.ceil(max * 0.55) ? 3 : used <= Math.ceil(max * 0.8) ? 2 : 1) - penalty);
  }
  const slips = (r.misses ?? 0) + (r.hintsUsed ?? 0);
  return slips === 0 ? 3 : slips <= 2 ? 2 : 1;
}

/** Positions of a list of SAN moves from a start FEN: fens[i] is the position before move i. */
export function replayFrom(moves: string[], fen?: string): { fens: string[]; moves: { from: string; to: string; san: string }[] } {
  const c = fen ? new Chess(fen) : new Chess();
  const fens = [c.fen()];
  const out: { from: string; to: string; san: string }[] = [];
  for (const m of moves) {
    const mv = c.move(m);
    out.push({ from: mv.from, to: mv.to, san: mv.san });
    fens.push(c.fen());
  }
  return { fens, moves: out };
}

/** Whether a move matches the expected SAN, ignoring check marks and annotation. */
export const sameSan = (a: string, b: string) => a.replace(/[+#!?]+$/, '') === b.replace(/[+#!?]+$/, '');

/** The outcome of a duel position for `side`, or null while the game goes on. */
export function duelOutcome(c: Chess, side: 'w' | 'b'): { result: 'win' | 'draw' | 'loss'; reason: string } | null {
  if (c.isCheckmate()) return c.turn() === side ? { result: 'loss', reason: 'Checkmate.' } : { result: 'win', reason: 'Checkmate!' };
  if (c.isStalemate()) return { result: 'draw', reason: 'Stalemate.' };
  if (c.isInsufficientMaterial()) return { result: 'draw', reason: 'Not enough material to mate.' };
  if (c.isThreefoldRepetition()) return { result: 'draw', reason: 'Threefold repetition.' };
  if (c.isDraw()) return { result: 'draw', reason: 'Fifty-move rule.' };
  return null;
}
