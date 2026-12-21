/**
 * The campaign's AI narrators. Each chapter's narrator retells its intro and epilogue in character, and answers
 * "Ask the narrator" with a Socratic question instead of a move. The written texts in story.ts are the fallback,
 * so the campaign works fully offline and without a key.
 *
 * Same guarantees as the coach: the engine and the story data are the ground truth; the AI may only mention moves
 * that appear in the chapter, and a hint may not mention any move at all.
 */
import type { CoachDeps, CoachResult } from '../ai/coach';
import type { ChatMessage } from '../ai/provider';
import { LEVEL_STYLE } from '../ai/prompts';
import { extractJson, filterUnverifiedMoves, normalizeSan } from '../ai/validate';
import { actOf, chapterMoves, type Chapter } from './story';

export interface Narration {
  text: string;
}

export type NarrationKind = 'intro' | 'outro' | 'hint';

export interface NarrationContext {
  /** Outro: how the trial went, in plain words ("no mistakes", "2 wrong moves", "won in 18 moves"). */
  performance?: string;
  /** Hint: the position and the move the player must find (the AI must never reveal it). */
  fen?: string;
  answerSan?: string;
  /** Hint: the chapter's own question for this step, so the AI stays on the same idea. */
  question?: string;
}

const SCHEMA = '{"narration": string}';

export function narrationPrompt(c: Chapter, kind: NarrationKind, ctx: NarrationContext, level: CoachDeps['level']): ChatMessage[] {
  const n = actOf(c).narrator;
  const rules = [
    `You are ${n.persona}`,
    'You narrate one chapter of a chess-history story campaign inside a chess-learning app. Stay in character, speak directly to the player as "you", and keep the history accurate: use only the facts given.',
    'Never invent moves. Only mention moves that appear in the data, in SAN exactly as given.',
    LEVEL_STYLE[level],
    'Answer with a single JSON object only, no markdown.',
    `JSON schema: ${SCHEMA}`,
  ];
  const data: Record<string, unknown> = {
    chapter: `${c.number}. ${c.title}`,
    year: c.year,
    place: c.place,
    history: c.history,
    lesson: c.lesson,
  };
  let task: string;
  if (kind === 'intro') {
    data.moves_san = chapterMoves(c);
    data.example_intro = c.intro;
    task =
      'Write the chapter introduction in 3 to 5 sentences: set the scene, tell what happened in history, and tell the player what they will do now. Do not reveal winning moves.';
  } else if (kind === 'outro') {
    data.moves_san = chapterMoves(c);
    data.performance = ctx.performance ?? '';
    data.keepsake = c.keepsake.name;
    data.example_outro = c.outro;
    task =
      'The player has just completed the chapter. In 3 to 4 sentences, react to how they did (be honest but warm), restate the lesson in one memorable line, and hand them the keepsake.';
  } else {
    data.position_fen = ctx.fen ?? '';
    data.question_idea = ctx.question ?? '';
    task =
      'The player is stuck. Ask ONE or TWO short Socratic questions that lead them toward the idea, in character. Never name or describe any move, piece destination or square sequence; do not use chess notation at all.';
  }
  return [
    { role: 'system', content: rules.join('\n') },
    { role: 'user', content: `${task}\n${JSON.stringify(data)}` },
  ];
}

export function validateNarration(v: unknown): Narration | null {
  if (!v || typeof v !== 'object') return null;
  const t = (v as { narration?: unknown }).narration;
  if (typeof t !== 'string' || t.trim().length < 12) return null;
  return { text: t.trim().slice(0, 1200) };
}

/** Keeps only sentences whose moves are in `allowed`; hints allow none. Rejects hints that leak the answer. */
export function sanitizeNarration(n: Narration, allowed: string[], answerSan?: string): { value: Narration; dropped: string[] } | null {
  const set = new Set(allowed.map(normalizeSan));
  const f = filterUnverifiedMoves(n.text, set);
  if (!f.text) return null;
  if (answerSan) {
    const bare = normalizeSan(answerSan);
    if (f.text.includes(bare) || f.text.includes(answerSan)) return null;
  }
  return { value: { text: f.text }, dropped: f.dropped };
}

export function fallbackNarration(c: Chapter, kind: NarrationKind, ctx: NarrationContext): Narration {
  if (kind === 'intro') return { text: c.intro };
  if (kind === 'outro') return { text: c.outro };
  return { text: ctx.question ?? 'Look for checks, captures and threats first.' };
}

/** Narrates a chapter moment. Cached per chapter, kind, context, level and model; falls back to the written text. */
export async function narrate(deps: CoachDeps, c: Chapter, kind: NarrationKind, ctx: NarrationContext = {}): Promise<CoachResult<Narration>> {
  const variant = kind === 'outro' ? (ctx.performance ?? '') : kind === 'hint' ? `${ctx.fen ?? ''}` : '';
  const key = `story|${c.id}|${kind}|${variant}|${deps.level}|${deps.model}`;
  const fallback = () => fallbackNarration(c, kind, ctx);
  const cached = (await deps.cache?.get(key)) as { value: Narration; dropped: string[] } | undefined;
  if (cached?.value?.text) return { value: cached.value, dropped: cached.dropped ?? [], corrected: false, source: 'cache' };
  if (!deps.provider) return { value: fallback(), source: 'fallback', dropped: [], corrected: false, error: 'No AI provider configured.' };
  // The offline demo provider has no storyteller: the chapter book is the narration.
  if (deps.provider.id === 'mock') return { value: fallback(), source: 'fallback', dropped: [], corrected: false };

  const allowed = kind === 'hint' ? [] : chapterMoves(c);
  let lastError = 'The narrator’s answer could not be validated.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await deps.provider.complete({
        messages: narrationPrompt(c, kind, ctx, deps.level),
        maxTokens: kind === 'hint' ? 160 : 420,
        temperature: 0.8,
        json: true,
      });
      const parsed = validateNarration(extractJson(raw));
      if (!parsed) {
        lastError = 'The AI returned malformed JSON.';
        continue;
      }
      const clean = sanitizeNarration(parsed, allowed, kind === 'hint' ? ctx.answerSan : undefined);
      if (!clean) {
        lastError = 'The narrator mentioned moves that could not be verified.';
        continue;
      }
      await deps.cache?.set(key, clean);
      return { value: clean.value, dropped: clean.dropped, corrected: false, source: 'llm' };
    } catch (e) {
      lastError = (e as Error).message;
      if ((e as { kind?: string }).kind && (e as { kind?: string }).kind !== 'bad_response') break;
    }
  }
  return { value: fallback(), source: 'fallback', dropped: [], corrected: false, error: lastError };
}
