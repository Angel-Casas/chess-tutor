/**
 * Validation for LLM output. Nothing the LLM says about chess is shown unless it passes here:
 * 1. parse JSON (tolerating code fences / leading prose),
 * 2. check the schema,
 * 3. check every move the LLM mentions against chess.js / the engine data,
 *    dropping sentences that cite moves we cannot verify.
 */
import type { ExplainMoveOutput, HintOutput, LessonsOutput, OpeningOutput } from './prompts';

export function extractJson(text: string): unknown {
  if (typeof text !== 'string') return null;
  let t = text.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence?.[1]) t = fence[1].trim();
  const start = t.indexOf('{');
  if (start < 0) return null;
  // find matching closing brace, respecting strings
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(t.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max = 2000): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const strArr = (v: unknown, maxItems = 8): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => isStr(x, 400)).slice(0, maxItems) : null;

export function validateExplain(v: unknown): ExplainMoveOutput | null {
  if (!isObj(v) || !isStr(v.summary) || !isStr(v.idea)) return null;
  const better = v.better_move_san;
  if (!(better === null || better === undefined || typeof better === 'string')) return null;
  return {
    summary: v.summary.trim(),
    idea: v.idea.trim(),
    better_move_san: typeof better === 'string' && better.trim() ? better.trim() : null,
    themes: strArr(v.themes, 5) ?? [],
  };
}

export function validateHint(v: unknown): HintOutput | null {
  if (!isObj(v) || !isStr(v.hint, 600)) return null;
  return { hint: v.hint.trim(), themes: strArr(v.themes, 5) ?? [] };
}

export function validateLessons(v: unknown): LessonsOutput | null {
  if (!isObj(v) || !Array.isArray(v.lessons) || !isStr(v.overall)) return null;
  const lessons = v.lessons
    .filter(isObj)
    .filter((l) => isStr(l.title, 200) && isStr(l.explanation))
    .map((l) => ({
      title: (l.title as string).trim(),
      explanation: (l.explanation as string).trim(),
      move_number: typeof l.move_number === 'number' && Number.isFinite(l.move_number) ? l.move_number : null,
    }))
    .slice(0, 3);
  if (lessons.length === 0) return null;
  return { lessons, overall: v.overall.trim() };
}

export function validateOpening(v: unknown): OpeningOutput | null {
  if (!isObj(v) || !isStr(v.summary)) return null;
  const pw = strArr(v.plans_white, 5);
  const pb = strArr(v.plans_black, 5);
  if (!pw?.length || !pb?.length) return null;
  return { summary: v.summary.trim(), plans_white: pw, plans_black: pb, typical_mistakes: strArr(v.typical_mistakes, 4) ?? [] };
}

// ---- move mentions -----------------------------------------------------------

/**
 * Tokens that unambiguously denote a move: piece moves (Nf3, Raxd1), pawn captures (exd5),
 * promotions (e8=Q), castling, and pawn pushes written with a move number (12.e4 or 12...e5).
 * Bare squares like "d5" are treated as squares, not moves.
 */
const MOVE_RE =
  /(?<![A-Za-z0-9])(?:\d+\.(?:\.\.)?\s*)?(O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=?[QRBN])?|[a-h][18]=?[QRBN])[+#]?(?![A-Za-z0-9])/g;
const NUMBERED_PAWN_RE = /(?<![A-Za-z0-9])\d+\.(?:\.\.)?\s*([a-h][1-8])[+#]?(?![A-Za-z0-9])/g;

export function normalizeSan(san: string): string {
  return san.replace(/[+#!?]+$/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O').replace(/([a-h][18])([QRBN])$/, '$1=$2');
}

export function extractMoveMentions(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(MOVE_RE)) if (m[1]) out.push(normalizeSan(m[1]));
  for (const m of text.matchAll(NUMBERED_PAWN_RE)) if (m[1]) out.push(normalizeSan(m[1]));
  return out;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?][)"'\]]?)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Removes every sentence that mentions a move not in `allowed`. Returns null if nothing is left. */
export function filterUnverifiedMoves(text: string, allowed: Set<string>): { text: string | null; dropped: string[] } {
  const dropped: string[] = [];
  // Sentence splitting must not break on move numbers like "12." — protect them first.
  const protectedText = text.replace(/(?<![A-Za-z0-9])(\d+)\.(\.\.)?/g, (_m, n: string, dots?: string) => `${n}\u2024${dots ? '\u2024\u2024' : ''}`);
  const kept = splitSentences(protectedText).filter((s) => {
    const restored = s.replace(/\u2024/g, '.');
    const bad = extractMoveMentions(restored).filter((m) => !allowed.has(m));
    dropped.push(...bad);
    return bad.length === 0;
  });
  const out = kept.join(' ').replace(/\u2024/g, '.').trim();
  return { text: out.length ? out : null, dropped };
}

export interface MoveContext {
  /** Every SAN that appears in the engine data / game we sent (already legal by construction). */
  allowedSan: string[];
  /** Engine's best move in SAN. */
  engineBestSan: string;
  playedSan: string;
  playedIsBest: boolean;
}

export interface Sanitized<T> {
  value: T;
  /** Moves the LLM mentioned that could not be verified and were removed. */
  dropped: string[];
  /** True when the LLM's suggested move contradicted the engine and was replaced. */
  corrected: boolean;
}

export function allowedSet(ctx: { allowedSan: string[] }): Set<string> {
  return new Set(ctx.allowedSan.map(normalizeSan));
}

export function sanitizeExplain(out: ExplainMoveOutput, ctx: MoveContext): Sanitized<ExplainMoveOutput> | null {
  const allowed = allowedSet(ctx);
  const summary = filterUnverifiedMoves(out.summary, allowed);
  const idea = filterUnverifiedMoves(out.idea, allowed);
  if (!summary.text || !idea.text) return null;
  const engineBest = normalizeSan(ctx.engineBestSan);
  let better: string | null = ctx.playedIsBest ? null : engineBest;
  let corrected = false;
  if (out.better_move_san && !ctx.playedIsBest && normalizeSan(out.better_move_san) !== engineBest) corrected = true;
  if (out.better_move_san && ctx.playedIsBest) {
    corrected = normalizeSan(out.better_move_san) !== normalizeSan(ctx.playedSan);
    better = null;
  }
  return {
    value: { summary: summary.text, idea: idea.text, better_move_san: better, themes: out.themes },
    dropped: [...summary.dropped, ...idea.dropped],
    corrected,
  };
}

/** A hint must not give away the move: no move mentions at all, and not the best move's destination square. */
export function sanitizeHint(out: HintOutput, bestSan: string, bestTo: string): Sanitized<HintOutput> | null {
  const mentions = extractMoveMentions(out.hint);
  const lower = out.hint.toLowerCase();
  const best = normalizeSan(bestSan).toLowerCase();
  if (mentions.length > 0 || lower.includes(best) || new RegExp(`\\b${bestTo}\\b`, 'i').test(out.hint)) return null;
  return { value: out, dropped: [], corrected: false };
}

export function sanitizeLessons(out: LessonsOutput, allowedSan: string[]): Sanitized<LessonsOutput> | null {
  const allowed = allowedSet({ allowedSan });
  const dropped: string[] = [];
  const lessons = out.lessons
    .map((l) => {
      const t = filterUnverifiedMoves(l.title, allowed);
      const e = filterUnverifiedMoves(l.explanation, allowed);
      dropped.push(...t.dropped, ...e.dropped);
      return t.text && e.text ? { ...l, title: t.text, explanation: e.text } : null;
    })
    .filter((l): l is LessonsOutput['lessons'][number] => l !== null);
  const overall = filterUnverifiedMoves(out.overall, allowed);
  dropped.push(...overall.dropped);
  if (lessons.length === 0) return null;
  return { value: { lessons, overall: overall.text ?? '' }, dropped, corrected: false };
}

export function sanitizeOpening(out: OpeningOutput, allowedSan: string[]): Sanitized<OpeningOutput> | null {
  const allowed = allowedSet({ allowedSan });
  const dropped: string[] = [];
  const clean = (arr: string[]) =>
    arr
      .map((s) => {
        const r = filterUnverifiedMoves(s, allowed);
        dropped.push(...r.dropped);
        return r.text;
      })
      .filter((s): s is string => !!s);
  const summary = filterUnverifiedMoves(out.summary, allowed);
  dropped.push(...summary.dropped);
  if (!summary.text) return null;
  return {
    value: {
      summary: summary.text,
      plans_white: clean(out.plans_white),
      plans_black: clean(out.plans_black),
      typical_mistakes: clean(out.typical_mistakes),
    },
    dropped,
    corrected: false,
  };
}
