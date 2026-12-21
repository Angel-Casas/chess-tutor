/**
 * Model panel: two AI tutors (two different models) each defend a different candidate move,
 * then answer each other, and the player rules who is right. The engine settles the case.
 *
 * Everything here is pure (no React, no engine, no network) apart from `runDebateTurn`, which
 * takes a provider. The engine's numbers are never shown to the models, so neither tutor can
 * simply quote the answer; each gets only real lines to argue from.
 */
import type { ChatMessage, AIProvider } from '../ai/provider';
import { LEVEL_STYLE, type PlayerLevel } from '../ai/prompts';
import { extractJson, filterUnverifiedMoves, normalizeSan } from '../ai/validate';
import { classifyCpLoss, type Verdict } from '../coach/classify';

// ---- Cases -----------------------------------------------------------------------------

export interface Candidate {
  san: string;
  uci: string;
  /** The engine's line starting with this move, SAN. */
  lineSan: string[];
  /** Engine eval after this move, centipawns from the mover's point of view. */
  cp: number;
}

export interface PanelCase {
  id: string;
  /** Where the position came from. */
  source: 'yours' | 'classic';
  title: string;
  subtitle: string;
  fen: string;
  /** Exactly two candidates, in the order the tutors argue them (A first). */
  candidates: [Candidate, Candidate];
  /** For a case from the player's game: which candidate the player actually chose. */
  playedIndex?: 0 | 1;
}

export type Ruling = 0 | 1 | 'both';

/** Within this many centipawns the two moves are treated as equally good. */
export const CLOSE_CALL = 30;

export function gapOf(c: PanelCase): number {
  return Math.abs(c.candidates[0].cp - c.candidates[1].cp);
}

/** The correct ruling: the stronger move's side, or "both" when the difference is tiny. */
export function correctRuling(c: PanelCase): Ruling {
  const [a, b] = c.candidates;
  if (Math.abs(a.cp - b.cp) < CLOSE_CALL) return 'both';
  return a.cp > b.cp ? 0 : 1;
}

/** Verdict for the weaker move, as the live coach would call it. */
export function weakerVerdict(c: PanelCase): Verdict {
  return classifyCpLoss(gapOf(c));
}

/**
 * Picks two moves worth arguing about from an engine multipv list (best first, mover's cp).
 * Prefers a rival that is clearly but not absurdly worse (40–250 cp), so the case is decidable
 * and the weaker move is still tempting. Returns null with fewer than two moves.
 */
export function pickPair(lines: Candidate[]): [Candidate, Candidate] | null {
  if (lines.length < 2) return null;
  const best = lines[0]!;
  const rest = lines.slice(1);
  const interesting = rest.find((l) => best.cp - l.cp >= 40 && best.cp - l.cp <= 250);
  const rival = interesting ?? rest.reduce((a, b) => (best.cp - b.cp > best.cp - a.cp ? b : a));
  return [best, rival];
}

/** Puts the stronger move on a random side so the player cannot learn "A is always right". */
export function shuffled(pair: [Candidate, Candidate], coin: number): [Candidate, Candidate] {
  return coin < 0.5 ? [pair[0], pair[1]] : [pair[1], pair[0]];
}

// ---- Judge record ----------------------------------------------------------------------

export interface ModelRecord {
  /** Cases this model argued. */
  argued: number;
  /** Times its move was the right one (or a close call). */
  right: number;
  /** Times the player sided with it. */
  persuaded: number;
  /** Times the player sided with it while it was wrong. */
  fooled: number;
}

export interface JudgeStats {
  points: number;
  rulings: number;
  correct: number;
  streak: number;
  bestStreak: number;
  models: Record<string, ModelRecord>;
  /** Ids of cases already judged (cases from the player's games are not repeated). */
  judged: string[];
}

export const EMPTY_STATS: JudgeStats = { points: 0, rulings: 0, correct: 0, streak: 0, bestStreak: 0, models: {}, judged: [] };

export const RANKS: readonly { min: number; title: string }[] = [
  { min: 0, title: 'Clerk of the Court' },
  { min: 8, title: 'Juror' },
  { min: 20, title: 'Magistrate' },
  { min: 40, title: 'Judge' },
  { min: 70, title: 'High Court Judge' },
  { min: 110, title: 'Chief Justice' },
];

export function rankFor(points: number): { title: string; next: { title: string; at: number } | null } {
  let i = 0;
  for (let k = 0; k < RANKS.length; k++) if (points >= RANKS[k]!.min) i = k;
  const nx = RANKS[i + 1];
  return { title: RANKS[i]!.title, next: nx ? { title: nx.title, at: nx.min } : null };
}

/** Points for one ruling: +2 when right, +1 more when you said you were sure; −1 for a sure wrong call. */
export function pointsFor(right: boolean, sure: boolean): number {
  if (right) return sure ? 3 : 2;
  return sure ? -1 : 0;
}

export function recordRuling(
  stats: JudgeStats,
  c: PanelCase,
  models: [string, string],
  ruling: Ruling,
  sure: boolean,
): { stats: JudgeStats; right: boolean; delta: number } {
  const truth = correctRuling(c);
  const right = ruling === truth;
  const delta = pointsFor(right, sure);
  const modelsRec = { ...stats.models };
  models.forEach((m, i) => {
    const r = { ...(modelsRec[m] ?? { argued: 0, right: 0, persuaded: 0, fooled: 0 }) };
    r.argued++;
    const isRight = truth === 'both' || truth === i;
    if (isRight) r.right++;
    if (ruling === i) {
      r.persuaded++;
      if (!isRight) r.fooled++;
    }
    modelsRec[m] = r;
  });
  const streak = right ? stats.streak + 1 : 0;
  return {
    right,
    delta,
    stats: {
      points: Math.max(0, stats.points + delta),
      rulings: stats.rulings + 1,
      correct: stats.correct + (right ? 1 : 0),
      streak,
      bestStreak: Math.max(stats.bestStreak, streak),
      models: modelsRec,
      judged: [...stats.judged.filter((id) => id !== c.id), c.id].slice(-500),
    },
  };
}

// ---- Prompts ----------------------------------------------------------------------------

export interface DebateSide {
  /** Display name of the tutor's model. */
  name: string;
  move: string;
  line: string[];
}

export interface OpeningOutput {
  headline: string;
  argument: string;
}
export interface RebuttalOutput {
  rebuttal: string;
}
export interface AnswerOutput {
  answer: string;
}

const OPENING_SCHEMA =
  '{"headline": string (your case in at most 10 words), "argument": string (2-4 sentences: the idea, the threat or plan, and why it beats the rival move)}';
const REBUTTAL_SCHEMA = '{"rebuttal": string (1-3 sentences answering the rival tutor directly)}';
const ANSWER_SCHEMA = '{"answer": string (1-3 sentences)}';

function sideToMove(fen: string) {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

function system(me: DebateSide, rival: DebateSide, level: PlayerLevel, schema: string): ChatMessage {
  return {
    role: 'system',
    content: [
      `You are ${me.name}, a chess tutor on a two-tutor debate panel. The other tutor, ${rival.name}, argues for a different move.`,
      'A student will listen to both of you and rule who is right, so argue for YOUR move clearly and with conviction.',
      'Be honest: never claim a forced win, mate or material gain that your line does not show. You may admit a small drawback, then explain why your move is still better.',
      'Never invent moves. Only mention moves that appear in the data, written in SAN exactly as given.',
      'Do not mention engines, computers, evaluations or numbers of pawns.',
      'Speak to the student in the first person, like a tutor making a case. No markdown.',
      LEVEL_STYLE[level],
      `Answer with a single JSON object only. JSON schema: ${schema}`,
    ].join('\n'),
  };
}

function caseData(fen: string, me: DebateSide, rival: DebateSide) {
  return {
    fen,
    side_to_move: sideToMove(fen),
    your_move: me.move,
    your_line: me.line,
    rival_move: rival.move,
    rival_line: rival.line,
  };
}

export function openingPrompt(fen: string, me: DebateSide, rival: DebateSide, level: PlayerLevel): ChatMessage[] {
  return [
    system(me, rival, level, OPENING_SCHEMA),
    { role: 'user', content: `Make your opening statement for ${me.move}.\n${JSON.stringify(caseData(fen, me, rival))}` },
  ];
}

export function rebuttalPrompt(fen: string, me: DebateSide, rival: DebateSide, rivalSaid: string, level: PlayerLevel): ChatMessage[] {
  return [
    system(me, rival, level, REBUTTAL_SCHEMA),
    {
      role: 'user',
      content: `${rival.name} just argued for ${rival.move}: "${rivalSaid}"\nAnswer them: point out what their move allows or misses, and defend ${me.move}.\n${JSON.stringify(caseData(fen, me, rival))}`,
    },
  ];
}

export function questionPrompt(fen: string, me: DebateSide, rival: DebateSide, question: string, level: PlayerLevel): ChatMessage[] {
  return [
    system(me, rival, level, ANSWER_SCHEMA),
    {
      role: 'user',
      content: `The student cross-examines you: "${question.slice(0, 300)}"\nAnswer honestly and briefly, still defending ${me.move} where you can.\n${JSON.stringify(caseData(fen, me, rival))}`,
    },
  ];
}

// ---- Validation -------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function allowedFor(c: PanelCase): Set<string> {
  return new Set(c.candidates.flatMap((x) => [x.san, ...x.lineSan]).map(normalizeSan));
}

export function validateOpening(v: unknown, allowed: Set<string>): { value: OpeningOutput; dropped: string[] } | null {
  if (!isObj(v)) return null;
  const h = str(v.headline, 200);
  const a = str(v.argument, 1500);
  if (!h || !a) return null;
  const hh = filterUnverifiedMoves(h, allowed);
  const aa = filterUnverifiedMoves(a, allowed);
  if (!aa.text) return null;
  return { value: { headline: hh.text ?? h.replace(/[^\w\s',!?-]/g, ''), argument: aa.text }, dropped: [...hh.dropped, ...aa.dropped] };
}

export function validateText<K extends 'rebuttal' | 'answer'>(
  key: K,
  v: unknown,
  allowed: Set<string>,
): { value: Record<K, string>; dropped: string[] } | null {
  if (!isObj(v)) return null;
  const t = str(v[key], 1200);
  if (!t) return null;
  const f = filterUnverifiedMoves(t, allowed);
  if (!f.text) return null;
  return { value: { [key]: f.text } as Record<K, string>, dropped: f.dropped };
}

export interface TurnResult<T> {
  value: T;
  source: 'llm' | 'fallback';
  dropped: string[];
  error?: string;
}

/** Calls one tutor, validates, retries once, and falls back to a plain statement built from the line. */
export async function runDebateTurn<T>(
  provider: AIProvider | null,
  messages: ChatMessage[],
  maxTokens: number,
  validate: (v: unknown) => { value: T; dropped: string[] } | null,
  fallback: () => T,
): Promise<TurnResult<T>> {
  if (!provider) return { value: fallback(), source: 'fallback', dropped: [], error: 'No AI provider configured.' };
  let error = 'The answer could not be checked.';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await provider.complete({ messages, maxTokens, json: true, temperature: 0.7 });
      const ok = validate(extractJson(raw));
      if (ok) return { value: ok.value, source: 'llm', dropped: ok.dropped };
      error = 'The tutor mentioned moves that could not be verified.';
    } catch (e) {
      error = (e as Error).message;
      const kind = (e as { kind?: string }).kind;
      if (kind && kind !== 'bad_response') break;
    }
  }
  return { value: fallback(), source: 'fallback', dropped: [], error };
}

export function fallbackOpening(me: DebateSide): OpeningOutput {
  const cont = me.line.slice(1, 4).join(' ');
  return {
    headline: `${me.move} is the practical choice`,
    argument: cont ? `I play ${me.move}. Look at how the game continues: ${me.move} ${cont}. My pieces stay active and the plan is easy to follow.` : `I play ${me.move}: it is simple and keeps my position together.`,
  };
}

export function fallbackRebuttal(me: DebateSide, rival: DebateSide): RebuttalOutput {
  return { rebuttal: `${rival.move} looks natural, but compare the lines: after ${me.move} I keep more control of the position.` };
}

// ---- Model names -------------------------------------------------------------------------

/** "deepseek-ai/DeepSeek-V3.1" → "DeepSeek V3.1"; "gpt-4o-mini" → "GPT 4o Mini". */
export function prettyModel(id: string): string {
  const last = id.split('/').pop() ?? id;
  const words = last
    .replace(/[:_]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((w) => {
      const lw = w.toLowerCase();
      if (['gpt', 'glm', 'qwq'].includes(lw)) return lw.toUpperCase();
      if (lw === 'deepseek') return 'DeepSeek';
      if (/^\d/.test(w) || /[A-Z]/.test(w)) return w;
      return w[0]!.toUpperCase() + w.slice(1);
    });
  return words.join(' ').slice(0, 40) || id;
}

// ---- Offline demo tutors -----------------------------------------------------------------

/** Plausible debate text with no key, built only from the lines, so the whole flow can be tried. */
export function demoTurn(kind: 'opening' | 'rebuttal' | 'answer', me: DebateSide, rival: DebateSide, seed: number): string {
  const reply = me.line[1];
  const follow = me.line.slice(2, 4).join(' ');
  const openers = [
    `${me.move} asks the most direct question of the position.`,
    `I want to play with purpose here, and ${me.move} does exactly that.`,
    `${me.move} is the move a patient player finds.`,
  ];
  if (kind === 'opening') {
    return JSON.stringify({
      headline: [`${me.move}: keep the pressure on`, `Why ${me.move} is the honest move`, `${me.move} improves the worst piece`][seed % 3],
      argument: `${openers[seed % 3]} ${reply ? `After ${me.move} ${reply}${follow ? ` ${follow}` : ''}, my pieces work together and the plan is easy to follow.` : 'It keeps everything protected.'} ${rival.move} looks tempting, but it lets the opponent breathe. (Demo tutor, no AI key.)`,
    });
  }
  if (kind === 'rebuttal') {
    return JSON.stringify({
      rebuttal: `My colleague likes ${rival.move}, but ask what it does for the next three moves. With ${me.move} the plan is clear${reply ? `, and even after ${reply} I keep the initiative` : ''}. (Demo tutor.)`,
    });
  }
  return JSON.stringify({ answer: `Fair question. I still prefer ${me.move}: it keeps my pieces coordinated, while ${rival.move} needs everything to go right. (Demo tutor.)` });
}
