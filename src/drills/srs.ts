/**
 * Puzzles from the player's own mistakes, scheduled with a small SM-2 style
 * spaced-repetition algorithm. Pure and unit-tested; no DB or engine access here.
 */
import { isError } from '../coach/classify';
import type { MoveAnalysis, WeaknessTag } from '../coach/types';
import { findEngineIdea, type IdeaKind } from './ideas';

export type Grade = 'again' | 'hard' | 'good';

/** 'set' puzzles come with the app, matched to the player's level. */
export type PuzzleKind = 'mistake' | 'idea' | 'set';

/** Spaced-repetition state shared by puzzles and repertoire lines. */
export interface SrsCard {
  due: number;
  /** Current interval in days (0 = learning). */
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  lastGrade?: Grade;
  lastReviewed?: number;
}

export interface Puzzle extends SrsCard {
  /** `${gameId}:${ply}` for mistakes, `${gameId}:${ply}:idea` for engine ideas. */
  id: string;
  /** Missing on puzzles stored before engine ideas existed: treat as 'mistake'. */
  kind?: PuzzleKind;
  /** For engine-idea puzzles: what makes the best move hard to see. */
  ideas?: IdeaKind[];
  /** Maia's estimate for engine-idea puzzles: how often a player at `elo` plays the engine's move. */
  human?: HumanEstimate;
  gameId: string;
  createdAt: number;
  /** The analyzed mistake: position, engine best move and line, what was played. */
  move: MoveAnalysis;
  tags: WeaknessTag[];
}

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
/** Retry a failed puzzle after this long (same session if the player keeps drilling). */
export const RELEARN_DELAY = 10 * MINUTE;

/** Positions where the mover was already this far behind (cp) make poor puzzles: skip them. */
export const LOST_THRESHOLD = -500;

/** Builds new puzzles for every mistake / blunder not already in `existingIds`. */
export function puzzlesFromAnalyses(
  analyses: { gameId: string; createdAt: number; moves: MoveAnalysis[] }[],
  existingIds: Set<string>,
  now: number,
): Puzzle[] {
  const out: Puzzle[] = [];
  for (const a of analyses) {
    for (const m of a.moves) {
      const idea = findEngineIdea(m);
      const ideaId = `${a.gameId}:${m.ply}:idea`;
      if (idea && !existingIds.has(ideaId)) {
        out.push({ ...newCard(ideaId, a.gameId, m, now), kind: 'idea', ideas: idea.kinds });
      }
      if (!isError(m.verdict)) continue;
      if (m.uci === m.bestUci) continue;
      const moverBest = m.color === 'w' ? m.evalBeforeWhite : -m.evalBeforeWhite;
      if (moverBest <= LOST_THRESHOLD) continue;
      const id = `${a.gameId}:${m.ply}`;
      if (existingIds.has(id)) continue;
      out.push({ ...newCard(id, a.gameId, m, now), kind: 'mistake' });
    }
  }
  return out;
}

function newCard(id: string, gameId: string, m: MoveAnalysis, now: number): Puzzle {
  return { id, gameId, createdAt: now, move: m, tags: m.tags, due: now, interval: 0, ease: START_EASE, reps: 0, lapses: 0 };
}

export const kindOf = (p: Puzzle): PuzzleKind => p.kind ?? 'mistake';

/** Applies a review result and returns the updated puzzle. */
export function schedule<T extends SrsCard>(p: T, grade: Grade, now: number): T {
  const next = { ...p, lastGrade: grade, lastReviewed: now };
  if (grade === 'again') {
    next.lapses = p.lapses + 1;
    next.reps = 0;
    next.interval = 0;
    next.ease = Math.max(MIN_EASE, p.ease - 0.2);
    next.due = now + RELEARN_DELAY;
    return next;
  }
  next.reps = p.reps + 1;
  if (grade === 'hard') {
    next.ease = Math.max(MIN_EASE, p.ease - 0.15);
    next.interval = p.interval === 0 ? 1 : Math.max(1, Math.round(p.interval * 1.2));
  } else {
    next.interval = p.reps === 0 ? 1 : p.reps === 1 ? 3 : Math.round(Math.max(p.interval, 1) * p.ease);
  }
  next.due = now + next.interval * DAY;
  return next;
}

/** Puzzles due now, optionally limited to one weakness tag; failed and oldest-due first. */
export interface PuzzleFilter {
  kind?: PuzzleKind;
  tag?: WeaknessTag;
  idea?: IdeaKind;
  /** Keep engine ideas that Maia says most players at the rating would find anyway. */
  includeCommon?: boolean;
}

export interface HumanEstimate {
  /** Probability a player at `elo` plays the engine's best move. */
  p: number;
  elo: number;
  /** The move Maia thinks such a player would most likely play. */
  topUci: string;
}

/** Engine ideas that this share of players already find are not "hidden" ideas: left out of the deck. */
export const COMMON_HUMAN_P = 0.35;

export const isCommonIdea = (p: Puzzle) => kindOf(p) === 'idea' && !!p.human && p.human.p >= COMMON_HUMAN_P;

export function matches(p: Puzzle, f: PuzzleFilter = {}): boolean {
  if (f.kind && kindOf(p) !== f.kind) return false;
  if (!f.includeCommon && isCommonIdea(p)) return false;
  if (f.tag && !p.tags.includes(f.tag)) return false;
  if (f.idea && !(p.ideas ?? []).includes(f.idea)) return false;
  return true;
}

export function duePuzzles(all: Puzzle[], now: number, filter: PuzzleFilter | WeaknessTag = {}): Puzzle[] {
  const f: PuzzleFilter = typeof filter === 'string' ? { tag: filter } : filter;
  return all
    .filter((p) => p.due <= now && matches(p, f))
    .sort(
      (a, b) =>
        (a.lastGrade === 'again' ? 0 : 1) - (b.lastGrade === 'again' ? 0 : 1) ||
        // Among new engine ideas, the ones fewest humans find come first.
        (a.reps === 0 && b.reps === 0 ? (a.human?.p ?? 0.5) - (b.human?.p ?? 0.5) : 0) ||
        a.due - b.due,
    );
}

/**
 * Judges the player's answer. The engine is the judge: the engine's best move is always right;
 * another move counts if it keeps the eval within `ACCEPT_CP_LOSS` of the best.
 * @param answerCp eval (mover's POV) after the player's answer, from the engine; ignored if the answer is the best move.
 */
export const ACCEPT_CP_LOSS = 50;

export function judgeAnswer(p: Puzzle, answerUci: string, answerCp: number | null): { correct: boolean; cpLoss: number } {
  if (answerUci === p.move.bestUci) return { correct: true, cpLoss: 0 };
  if (answerCp === null) return { correct: false, cpLoss: Infinity };
  const moverBest = p.move.color === 'w' ? p.move.evalBeforeWhite : -p.move.evalBeforeWhite;
  const clamp = (v: number) => Math.max(-1000, Math.min(1000, v));
  const loss = Math.max(0, clamp(moverBest) - clamp(answerCp));
  return { correct: loss <= ACCEPT_CP_LOSS, cpLoss: loss };
}

/** Grade from how the attempt went. */
export function gradeFor(correct: boolean, usedHint: boolean, attempts: number): Grade {
  if (!correct) return 'again';
  return usedHint || attempts > 1 ? 'hard' : 'good';
}
