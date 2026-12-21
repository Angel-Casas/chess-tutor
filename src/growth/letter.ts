/**
 * "A note from your coach": a short, personal letter about the player's growth, written by the
 * AI from the numbers in the growth report only (no positions, no moves, so nothing to invent).
 * Falls back to a letter written from the same numbers when no AI is configured or it fails.
 */
import type { CoachDeps } from '../ai/coach';
import { LEVEL_STYLE } from '../ai/prompts';
import type { ChatMessage } from '../ai/provider';
import { extractJson } from '../ai/validate';
import { TAG_ADVICE, TAG_LABEL } from '../coach/types';
import type { GrowthReport } from './metrics';

export interface CoachLetter {
  greeting: string;
  body: string;
  focus: string;
}

export interface LetterResult {
  letter: CoachLetter;
  source: 'llm' | 'cache' | 'fallback';
  error?: string;
}

export interface LetterInput {
  games_reviewed: number;
  weeks_playing: number;
  games_this_week: number;
  accuracy_when_started: number | null;
  accuracy_now: number | null;
  skill_changes: { skill: string; change: string; percent_better: number | null }[];
  biggest_weakness: string | null;
  clean_game_streak: { current: number; best: number };
  rising_week_streak: { current: number; best: number };
  latest_honour: string | null;
  next_honour: string | null;
}

export function letterInput(r: GrowthReport, now: number): LetterInput {
  const thisWeek = r.rings[r.rings.length - 1];
  const acc = r.gains.find((g) => g.id === 'accuracy');
  const earned = r.milestones.filter((m) => m.earnedAt).sort((a, b) => b.earnedAt! - a.earnedAt!);
  const next = r.milestones.filter((m) => !m.earnedAt && m.progress).sort((a, b) => b.progress![0] / b.progress![1] - a.progress![0] / a.progress![1]);
  const worst = r.gains.filter((g) => g.tag && g.now !== null).sort((a, b) => b.now! - a.now!)[0];
  return {
    games_reviewed: r.stats.length,
    weeks_playing: r.rings.length,
    games_this_week: thisWeek && now - thisWeek.weekStart < 7 * 86_400_000 ? thisWeek.games : 0,
    accuracy_when_started: acc?.then ?? null,
    accuracy_now: acc?.now ?? null,
    skill_changes: r.gains
      .filter((g) => g.id !== 'accuracy' && g.gain !== null)
      .map((g) => ({ skill: g.label, change: g.sentence, percent_better: Math.round(g.gain! * 100) })),
    biggest_weakness: worst?.tag ? TAG_LABEL[worst.tag] : null,
    clean_game_streak: r.clean,
    rising_week_streak: r.rising,
    latest_honour: earned[0] ? `${earned[0].title}: ${earned[0].detail}` : null,
    next_honour: next[0] ? `${next[0].title}: ${next[0].detail}` : null,
  };
}

export const LETTER_SCHEMA =
  '{"greeting": string (a short opening line, max 8 words), "body": string (3-5 sentences: what genuinely improved, with the real numbers given, and what is holding the player back), "focus": string (one concrete habit to practise this week, 1 sentence)}';

export function letterPrompt(input: LetterInput, level: CoachDeps['level']): ChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'You are a warm, honest chess coach writing a short personal note to your student about their progress.',
        'Use only the numbers and facts given. Never invent statistics, games, moves or opponents. Do not mention any chess moves.',
        'Celebrate real skill gains, not effort or logins. If something got worse, say so kindly and give one way to fix it.',
        'Write in second person. No markdown. Answer with a single JSON object only.',
        LEVEL_STYLE[level],
        `JSON schema: ${LETTER_SCHEMA}`,
      ].join('\n'),
    },
    { role: 'user', content: `Write this week's note. Progress data:\n${JSON.stringify(input)}` },
  ];
}

const SAN_LIKE = /\b([KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O(-O)?)\b/;

export function validateLetter(v: unknown): CoachLetter | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const s = (x: unknown, max: number) => (typeof x === 'string' && x.trim().length > 0 && x.length <= max ? x.trim() : null);
  const greeting = s(o.greeting, 120);
  const body = s(o.body, 1200);
  const focus = s(o.focus, 300);
  if (!greeting || !body || !focus) return null;
  // The letter has no position to talk about: a move in it would be made up.
  if ([greeting, body, focus].some((t) => SAN_LIKE.test(t))) return null;
  return { greeting, body, focus };
}

/** Letter written from the numbers alone. */
export function fallbackLetter(input: LetterInput): CoachLetter {
  const parts: string[] = [];
  if (input.accuracy_when_started !== null && input.accuracy_now !== null) {
    parts.push(
      input.accuracy_now > input.accuracy_when_started
        ? `Your accuracy has climbed from ${input.accuracy_when_started}% to ${input.accuracy_now}% across ${input.games_reviewed} reviewed games.`
        : `Your accuracy sits at ${input.accuracy_now}% (it was ${input.accuracy_when_started}% when you started), so this is a good week to slow down and check each move.`,
    );
  } else {
    parts.push(`You have ${input.games_reviewed} reviewed game${input.games_reviewed === 1 ? '' : 's'} so far. A few more and I can show you real trends.`);
  }
  const best = [...input.skill_changes].filter((c) => (c.percent_better ?? 0) >= 10).sort((a, b) => b.percent_better! - a.percent_better!)[0];
  if (best) parts.push(best.change);
  const worse = input.skill_changes.find((c) => (c.percent_better ?? 0) <= -10);
  if (worse) parts.push(worse.change);
  if (input.clean_game_streak.current >= 2) parts.push(`You are on ${input.clean_game_streak.current} games in a row without a blunder.`);
  if (input.next_honour) parts.push(`Next on your honours board: ${input.next_honour.split(':')[0]}.`);
  const tag = (Object.keys(TAG_LABEL) as (keyof typeof TAG_LABEL)[]).find((t) => TAG_LABEL[t] === input.biggest_weakness);
  return {
    greeting: input.games_reviewed >= 10 ? 'You are growing. Here is the proof.' : 'Your first steps, on the record.',
    body: parts.join(' '),
    focus: tag ? TAG_ADVICE[tag] : 'Before every move, look at every check, capture and threat, for both sides.',
  };
}

export function letterKey(input: LetterInput, weekStart: number, model: string): string {
  return `growth-letter|${weekStart}|${input.games_reviewed}|${model}`;
}

export async function writeLetter(deps: CoachDeps, input: LetterInput, weekStart: number, force = false): Promise<LetterResult> {
  const key = letterKey(input, weekStart, deps.model);
  if (!force) {
    const cached = (await deps.cache?.get(key)) as CoachLetter | undefined;
    if (cached) return { letter: cached, source: 'cache' };
  }
  if (!deps.provider) return { letter: fallbackLetter(input), source: 'fallback', error: 'No AI provider configured.' };
  let error = 'The AI answer could not be used.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await deps.provider.complete({ messages: letterPrompt(input, deps.level), maxTokens: 450, json: true, temperature: 0.7 });
      const letter = validateLetter(extractJson(raw));
      if (letter) {
        await deps.cache?.set(key, letter);
        return { letter, source: 'llm' };
      }
    } catch (e) {
      error = (e as Error).message;
      if ((e as { kind?: string }).kind && (e as { kind?: string }).kind !== 'bad_response') break;
    }
  }
  return { letter: fallbackLetter(input), source: 'fallback', error };
}
