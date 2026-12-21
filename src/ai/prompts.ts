/** LLM prompt contracts (docs/DESIGN.md §5). Inputs are minimal; outputs are strict JSON. */
import type { ChatMessage } from './provider';

export type PlayerLevel = 'beginner' | 'intermediate' | 'advanced';

export const LEVEL_STYLE: Record<PlayerLevel, string> = {
  beginner:
    'The player is a beginner (under 1200). Use plain, friendly words. Explain one idea at a time. Avoid jargon; if you must use a term (fork, pin, tempo), explain it in a few words.',
  intermediate:
    'The player is intermediate (1200-1800). Name the concepts (pins, weak squares, pawn breaks, initiative) and connect them to concrete moves.',
  advanced:
    'The player is advanced (1800+). Be concise and concrete. Reference the engine line and positional nuances directly.',
};

const BASE_SYSTEM = [
  'You are a chess coach.',
  'A chess engine has already calculated everything; its evaluation and lines are always correct. Never contradict them.',
  'Never invent moves. Only mention moves that appear in the data you are given, written in SAN exactly as given.',
  'Explain the human idea behind the moves: plans, threats, piece activity, king safety, structure.',
  'Answer with a single JSON object only, no markdown, no extra text.',
].join(' ');

function system(level: PlayerLevel, schema: string): ChatMessage {
  return { role: 'system', content: `${BASE_SYSTEM}\n${LEVEL_STYLE[level]}\nJSON schema: ${schema}` };
}

// ---- explainMove -------------------------------------------------------------
export interface ExplainMoveInput {
  fen_before: string;
  side_to_move: 'white' | 'black';
  move_played_san: string;
  verdict: string;
  cp_loss: number;
  eval_before: string;
  eval_after: string;
  best_move_san: string;
  best_line_san: string[];
  opponent_reply_line_san: string[];
  alternatives: { san: string; eval: string }[];
  phase: string;
  /** Set for "find the engine idea" puzzles: why the best move is hard for humans to see. */
  engine_idea?: string[];
}
export interface ExplainMoveOutput {
  summary: string;
  idea: string;
  better_move_san: string | null;
  themes: string[];
}
export const EXPLAIN_SCHEMA =
  '{"summary": string (1-2 sentences: was the move good or bad and why), "idea": string (the idea behind the better move, 2-4 sentences), "better_move_san": string|null (must be best_move_san, or null if the played move was best), "themes": string[] (1-3 short tags like "pin", "development")}';

export function explainMovePrompt(input: ExplainMoveInput, level: PlayerLevel): ChatMessage[] {
  return [
    system(level, EXPLAIN_SCHEMA),
    {
      role: 'user',
      content: input.engine_idea
        ? `The engine's best move here is counterintuitive (${input.engine_idea.join(', ')}). Explain why it works even though most humans would not consider it, and what idea it carries. Engine data:\n${JSON.stringify(input)}`
        : `Explain this move to the player. Engine data:\n${JSON.stringify(input)}`,
    },
  ];
}

// ---- hint --------------------------------------------------------------------
export interface HintInput {
  fen: string;
  side_to_move: 'white' | 'black';
  eval: string;
  best_line_san: string[];
  phase: string;
}
export interface HintOutput {
  hint: string;
  themes: string[];
}
export const HINT_SCHEMA = '{"hint": string (1-2 sentences), "themes": string[]}';

export function hintPrompt(input: HintInput, level: PlayerLevel): ChatMessage[] {
  return [
    system(level, HINT_SCHEMA),
    {
      role: 'user',
      content:
        'Give the player an idea-level nudge toward the best plan. Do NOT reveal the move, the piece to move together with its destination, or any square the best move goes to. Talk about what to look for (a weak square, an undefended piece, a pawn break, a threat to parry).\n' +
        `Engine data (secret, for you only):\n${JSON.stringify(input)}`,
    },
  ];
}

// ---- gameLessons -------------------------------------------------------------
export interface LessonsInput {
  player_color: 'white' | 'black';
  opening: string | null;
  moves_san: string[];
  result: string;
  key_moments: { move_number: number; played_san: string; verdict: string; cp_loss: number; best_san: string; tags: string[] }[];
}
export interface LessonsOutput {
  lessons: { title: string; explanation: string; move_number: number | null }[];
  overall: string;
}
export const LESSONS_SCHEMA =
  '{"lessons": [{"title": string, "explanation": string, "move_number": number|null}] (exactly 3, biggest first), "overall": string (1-2 sentences)}';

export function lessonsPrompt(input: LessonsInput, level: PlayerLevel): ChatMessage[] {
  return [
    system(level, LESSONS_SCHEMA),
    {
      role: 'user',
      content: `From this reviewed game, give the 3 biggest lessons for the player, based on the key moments the engine found.\n${JSON.stringify(input)}`,
    },
  ];
}

// ---- explainOpening ------------------------------------------------------------
export interface OpeningInput {
  eco: string;
  name: string;
  moves_san: string[];
}
export interface OpeningOutput {
  summary: string;
  plans_white: string[];
  plans_black: string[];
  typical_mistakes: string[];
}
export const OPENING_SCHEMA =
  '{"summary": string, "plans_white": string[] (2-4), "plans_black": string[] (2-4), "typical_mistakes": string[] (1-3)}';

export function openingPrompt(input: OpeningInput, level: PlayerLevel): ChatMessage[] {
  return [
    system(level, OPENING_SCHEMA),
    {
      role: 'user',
      content: `Explain the main plans for both sides in this opening. Describe plans in words; only mention moves from the given move list.\n${JSON.stringify(input)}`,
    },
  ];
}
