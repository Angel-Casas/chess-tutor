/**
 * High-level AI coach calls: build the minimal prompt from engine data, call the provider,
 * validate + sanitize, retry once, and fall back to an engine-only text on failure.
 * Results are cached per FEN + move + kind + level + model. Calls happen only on user taps.
 */
import type { MoveAnalysis } from '../coach/types';
import { TAG_LABEL } from '../coach/types';
import { VERDICT_LABEL } from '../coach/classify';
import { formatEval } from '../engine/uci';
import { uciToMove } from '../game/chessUtil';
import type { AIProvider } from './provider';
import {
  explainMovePrompt,
  hintPrompt,
  lessonsPrompt,
  openingPrompt,
  type ExplainMoveOutput,
  type HintOutput,
  type LessonsOutput,
  type OpeningOutput,
  type PlayerLevel,
} from './prompts';
import {
  extractJson,
  sanitizeExplain,
  sanitizeHint,
  sanitizeLessons,
  sanitizeOpening,
  validateExplain,
  validateHint,
  validateLessons,
  validateOpening,
  type Sanitized,
} from './validate';

export interface ExplanationCache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export interface CoachResult<T> {
  value: T;
  source: 'llm' | 'cache' | 'fallback';
  dropped: string[];
  corrected: boolean;
  error?: string;
}

export interface CoachDeps {
  provider: AIProvider | null;
  level: PlayerLevel;
  model: string;
  cache?: ExplanationCache;
}

const color = (fen: string) => (fen.split(' ')[1] === 'b' ? 'black' : 'white') as 'white' | 'black';
const moverCpToWhite = (cp: number, fen: string) => (color(fen) === 'white' ? cp : -cp);

async function run<T>(
  deps: CoachDeps,
  key: string,
  call: () => Promise<string>,
  validate: (v: unknown) => T | null,
  sanitize: (v: T) => Sanitized<T> | null,
  fallback: () => T,
): Promise<CoachResult<T>> {
  const fullKey = `${key}|${deps.level}|${deps.model}`;
  const cached = (await deps.cache?.get(fullKey)) as Sanitized<T> | undefined;
  if (cached) return { ...cached, source: 'cache' };
  if (!deps.provider) {
    return { value: fallback(), source: 'fallback', dropped: [], corrected: false, error: 'No AI provider configured.' };
  }
  let lastError = 'The AI answer could not be validated.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await call();
      const parsed = validate(extractJson(raw));
      if (!parsed) {
        lastError = 'The AI returned malformed JSON.';
        continue;
      }
      const clean = sanitize(parsed);
      if (!clean) {
        lastError = 'The AI mentioned moves that could not be verified.';
        continue;
      }
      await deps.cache?.set(fullKey, clean);
      return { ...clean, source: 'llm' };
    } catch (e) {
      lastError = (e as Error).message;
      // Auth / offline / no-key errors will not fix themselves on retry.
      if ((e as { kind?: string }).kind && (e as { kind?: string }).kind !== 'bad_response') break;
    }
  }
  return { value: fallback(), source: 'fallback', dropped: [], corrected: false, error: lastError };
}

// ---- Why? --------------------------------------------------------------------------
export function explainMove(deps: CoachDeps, a: MoveAnalysis, engineIdea?: string[]): Promise<CoachResult<ExplainMoveOutput>> {
  const playedIsBest = a.verdict === 'best' || a.uci === a.bestUci;
  const allowedSan = [a.san, a.bestSan, ...a.bestLineSan, ...a.replyLineSan, ...a.alternatives.map((x) => x.san)];
  const input = {
    fen_before: a.fenBefore,
    side_to_move: color(a.fenBefore),
    move_played_san: a.san,
    verdict: a.verdict,
    cp_loss: a.cpLoss,
    eval_before: formatEval(a.evalBeforeWhite),
    eval_after: formatEval(a.evalAfterWhite),
    best_move_san: a.bestSan,
    best_line_san: a.bestLineSan,
    opponent_reply_line_san: a.replyLineSan.slice(0, 4),
    alternatives: a.alternatives.map((x) => ({ san: x.san, eval: formatEval(moverCpToWhite(x.cp, a.fenBefore)) })),
    phase: a.phase,
    ...(engineIdea?.length ? { engine_idea: engineIdea } : {}),
  };
  return run(
    deps,
    `why|${a.fenBefore}|${a.uci}${engineIdea?.length ? '|idea' : ''}`,
    () => deps.provider!.complete({ messages: explainMovePrompt(input, deps.level), maxTokens: 350, json: true }),
    validateExplain,
    (v) => sanitizeExplain(v, { allowedSan, engineBestSan: a.bestSan, playedSan: a.san, playedIsBest }),
    () => engineOnlyExplanation(a),
  );
}

export function engineOnlyExplanation(a: MoveAnalysis): ExplainMoveOutput {
  const best = a.uci === a.bestUci || a.verdict === 'best';
  return {
    summary: best
      ? `${a.san} is the engine's top choice (${formatEval(a.evalAfterWhite)}).`
      : `${VERDICT_LABEL[a.verdict]}: ${a.san} lost about ${(a.cpLoss / 100).toFixed(1)} pawns (${formatEval(a.evalBeforeWhite)} → ${formatEval(a.evalAfterWhite)}).`,
    idea: best
      ? `Engine line: ${a.bestLineSan.join(' ')}.`
      : `Engine prefers ${a.bestSan}; main line ${a.bestLineSan.join(' ')}.${a.replyLineSan.length ? ` After ${a.san}, the opponent's best reply is ${a.replyLineSan.slice(0, 3).join(' ')}.` : ''}`,
    better_move_san: best ? null : a.bestSan,
    themes: a.tags.map((t) => TAG_LABEL[t]),
  };
}

// ---- Hint --------------------------------------------------------------------------
export interface HintContext {
  fen: string;
  ply: number;
  bestUci: string;
  bestLineSan: string[];
  evalWhite: number;
  phase: string;
}

export function hint(deps: CoachDeps, h: HintContext): Promise<CoachResult<HintOutput>> {
  const best = uciToMove(h.fen, h.bestUci);
  const bestSan = best?.san ?? '';
  const bestTo = best?.to ?? h.bestUci.slice(2, 4);
  const input = { fen: h.fen, side_to_move: color(h.fen), eval: formatEval(h.evalWhite), best_line_san: h.bestLineSan, phase: h.phase };
  return run(
    deps,
    `hint|${h.fen}`,
    () => deps.provider!.complete({ messages: hintPrompt(input, deps.level), maxTokens: 150, json: true }),
    validateHint,
    (v) => sanitizeHint(v, bestSan, bestTo),
    () => engineOnlyHint(h),
  );
}

/** Idea-level hint derived only from the engine's best move, never naming it. */
export function engineOnlyHint(h: HintContext): HintOutput {
  const m = uciToMove(h.fen, h.bestUci);
  if (!m) return { hint: 'Look for checks, captures and threats first.', themes: [] };
  const pieceName: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  if (m.san.includes('#')) return { hint: 'There is a forced finish. Look at every check.', themes: ['mate'] };
  if (m.san.includes('+')) return { hint: 'A forcing move works here: look at your checks.', themes: ['check'] };
  if (m.captured) return { hint: `Something can be captured. Count attackers and defenders on your opponent's ${pieceName[m.captured]}s.`, themes: ['material'] };
  if (m.isKingsideCastle() || m.isQueensideCastle()) return { hint: 'Think about your king safety and connecting your rooks.', themes: ['king safety'] };
  return { hint: `Consider improving a ${pieceName[m.piece]}. Which one is doing the least right now?`, themes: ['activity'] };
}

// ---- Post-game lessons ---------------------------------------------------------------
export function gameLessons(
  deps: CoachDeps,
  game: { id: string; movesSan: string[]; playerColor: 'w' | 'b'; opening: string | null; result: string },
  keyMoments: MoveAnalysis[],
): Promise<CoachResult<LessonsOutput>> {
  const input = {
    player_color: game.playerColor === 'w' ? ('white' as const) : ('black' as const),
    opening: game.opening,
    moves_san: game.movesSan,
    result: game.result,
    key_moments: keyMoments.map((k) => ({
      move_number: Math.floor(k.ply / 2) + 1,
      played_san: k.san,
      verdict: k.verdict,
      cp_loss: k.cpLoss,
      best_san: k.bestSan,
      tags: k.tags,
    })),
  };
  const allowedSan = [...game.movesSan, ...keyMoments.flatMap((k) => [k.bestSan, ...k.bestLineSan, ...k.replyLineSan])];
  return run(
    deps,
    `lessons|${game.id}|${keyMoments.map((k) => k.ply).join(',')}`,
    () => deps.provider!.complete({ messages: lessonsPrompt(input, deps.level), maxTokens: 700, json: true }),
    validateLessons,
    (v) => sanitizeLessons(v, allowedSan),
    () => engineOnlyLessons(keyMoments),
  );
}

export function engineOnlyLessons(keyMoments: MoveAnalysis[]): LessonsOutput {
  const top = [...keyMoments].sort((a, b) => b.cpLoss - a.cpLoss).slice(0, 3);
  return {
    lessons: top.map((k) => ({
      title: `Move ${Math.floor(k.ply / 2) + 1}: ${k.san} (${VERDICT_LABEL[k.verdict].toLowerCase()})`,
      explanation: `Engine preferred ${k.bestSan} (line: ${k.bestLineSan.slice(0, 4).join(' ')}). Lost about ${(k.cpLoss / 100).toFixed(1)} pawns.${k.tags.length ? ` Tags: ${k.tags.map((t) => TAG_LABEL[t]).join(', ')}.` : ''}`,
      move_number: Math.floor(k.ply / 2) + 1,
    })),
    overall: top.length ? 'Engine-only summary of your biggest errors.' : 'No significant errors found. Well played!',
  };
}

// ---- Opening ---------------------------------------------------------------------------
export function explainOpening(deps: CoachDeps, o: { eco: string; name: string; movesSan: string[] }): Promise<CoachResult<OpeningOutput>> {
  const input = { eco: o.eco, name: o.name, moves_san: o.movesSan };
  return run(
    deps,
    `opening|${o.eco}|${o.name}`,
    () => deps.provider!.complete({ messages: openingPrompt(input, deps.level), maxTokens: 500, json: true }),
    validateOpening,
    (v) => sanitizeOpening(v, o.movesSan),
    () => ({
      summary: `${o.eco} ${o.name}: ${o.movesSan.join(' ')}.`,
      plans_white: ['Add an AI key in Settings for an explanation of the plans.'],
      plans_black: [],
      typical_mistakes: [],
    }),
  );
}
