import { describe, expect, it } from 'vitest';
import {
  extractJson,
  extractMoveMentions,
  filterUnverifiedMoves,
  sanitizeExplain,
  sanitizeHint,
  validateExplain,
  validateHint,
  validateLessons,
  validateOpening,
} from '../src/ai/validate';
import { explainMove, engineOnlyExplanation } from '../src/ai/coach';
import type { AIProvider } from '../src/ai/provider';
import type { MoveAnalysis } from '../src/coach/types';
import { MockProvider } from '../src/ai/mock';

describe('extractJson', () => {
  it('parses plain JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });
  it('strips code fences and surrounding prose', () => {
    expect(extractJson('Sure!\n```json\n{"a": "x}"}\n```\nhope this helps')).toEqual({ a: 'x}' });
  });
  it('returns null on malformed output', () => {
    expect(extractJson('no json here')).toBeNull();
    expect(extractJson('{"a": 1')).toBeNull();
    expect(extractJson('{a: 1}')).toBeNull();
  });
});

describe('schema validation', () => {
  it('accepts a valid explanation', () => {
    const v = validateExplain({ summary: 'S', idea: 'I', better_move_san: 'Nf3', themes: ['development', 3] });
    expect(v).toEqual({ summary: 'S', idea: 'I', better_move_san: 'Nf3', themes: ['development'] });
  });
  it('rejects missing or wrongly typed fields', () => {
    expect(validateExplain({ summary: 'S' })).toBeNull();
    expect(validateExplain({ summary: 'S', idea: 'I', better_move_san: 42 })).toBeNull();
    expect(validateExplain(null)).toBeNull();
    expect(validateExplain([])).toBeNull();
  });
  it('validates hints, lessons and openings', () => {
    expect(validateHint({ hint: '' })).toBeNull();
    expect(validateHint({ hint: 'Look at f7' })?.hint).toBe('Look at f7');
    expect(validateLessons({ lessons: [], overall: 'x' })).toBeNull();
    expect(validateLessons({ lessons: [{ title: 't', explanation: 'e', move_number: 'x' }], overall: 'o' })?.lessons[0]?.move_number).toBeNull();
    expect(validateOpening({ summary: 's', plans_white: ['a'], plans_black: [] })).toBeNull();
  });
});

describe('move mention extraction', () => {
  it('finds piece moves, captures, castling, promotions and numbered pawn moves', () => {
    const t = 'After 12.e4 Black plays Nf6, then exd5 and O-O; later e8=Q+ and 13...c5 or Raxd1#.';
    expect(extractMoveMentions(t).sort()).toEqual(['O-O', 'Nf6', 'Raxd1', 'c5', 'e4', 'e8=Q', 'exd5'].sort());
  });
  it('treats bare squares as squares, not moves', () => {
    expect(extractMoveMentions('Control the d5 square and the long diagonal toward h8.')).toEqual([]);
  });
});

describe('illegal / unverified move filtering', () => {
  const allowed = new Set(['Nf3', 'e5', 'Nc6', 'Bb5']);
  it('keeps sentences with verified moves and drops ones with unverified moves', () => {
    const r = filterUnverifiedMoves('Nf3 develops with tempo. Then Qxh7 wins instantly. Bb5 pins the knight.', allowed);
    expect(r.text).toBe('Nf3 develops with tempo. Bb5 pins the knight.');
    expect(r.dropped).toEqual(['Qxh7']);
  });
  it('does not split on move numbers', () => {
    const r = filterUnverifiedMoves('After 1. Nf3 the knight eyes e5. 2. Qh5 is bad.', allowed);
    expect(r.text).toBe('After 1. Nf3 the knight eyes e5.');
  });
  it('keeps parenthesised sentence endings intact', () => {
    expect(filterUnverifiedMoves('Nf3 is best. (Demo text from the mock AI.)', allowed).text).toBe('Nf3 is best. (Demo text from the mock AI.)');
  });
  it('returns null when everything is unverified', () => {
    expect(filterUnverifiedMoves('Qxf7# ends the game.', allowed).text).toBeNull();
  });
});

describe('sanitizeExplain', () => {
  const ctx = { allowedSan: ['e4', 'Nf3', 'Nc6', 'd4'], engineBestSan: 'Nf3', playedSan: 'd4', playedIsBest: false };
  it('replaces a better move that contradicts the engine', () => {
    const r = sanitizeExplain({ summary: 'd4 is fine.', idea: 'Nf3 develops.', better_move_san: 'Bc4', themes: [] }, ctx);
    expect(r?.value.better_move_san).toBe('Nf3');
    expect(r?.corrected).toBe(true);
  });
  it('drops sentences mentioning illegal moves', () => {
    const r = sanitizeExplain({ summary: 'd4 is fine. Kxe8 was possible.', idea: 'Nf3 develops.', better_move_san: 'Nf3', themes: [] }, ctx);
    expect(r?.value.summary).toBe('d4 is fine.');
    expect(r?.dropped).toEqual(['Kxe8']);
    expect(r?.corrected).toBe(false);
  });
  it('returns null when a required field ends up empty', () => {
    expect(sanitizeExplain({ summary: 'Qh5 wins.', idea: 'Nf3.', better_move_san: null, themes: [] }, ctx)).toBeNull();
  });
});

describe('sanitizeHint', () => {
  it('rejects hints that reveal the move or its destination', () => {
    expect(sanitizeHint({ hint: 'Play Nf3!', themes: [] }, 'Nf3', 'f3')).toBeNull();
    expect(sanitizeHint({ hint: 'Your knight belongs on f3.', themes: [] }, 'Nf3', 'f3')).toBeNull();
    expect(sanitizeHint({ hint: 'Develop a piece toward the centre.', themes: [] }, 'Nf3', 'f3')).not.toBeNull();
  });
});

describe('explainMove pipeline', () => {
  const a: MoveAnalysis = {
    ply: 2,
    color: 'w',
    san: 'Qh5',
    uci: 'd1h5',
    fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    fenAfter: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
    bestSan: 'Nf3',
    bestUci: 'g1f3',
    bestLineSan: ['Nf3', 'Nc6', 'Bb5'],
    replyLineSan: ['Nc6', 'Bc4', 'g6'],
    alternatives: [{ san: 'Nf3', uci: 'g1f3', cp: 40 }],
    evalBeforeWhite: 40,
    evalAfterWhite: -20,
    cpLoss: 60,
    verdict: 'inaccuracy',
    phase: 'opening',
    tags: [],
  };
  const provider = (outputs: string[]): AIProvider & { calls: number } => {
    const p = {
      id: 'fake',
      calls: 0,
      async complete() {
        return outputs[p.calls++] ?? '';
      },
      async listModels() {
        return [];
      },
      async testKey() {
        return { ok: true, message: '' };
      },
    };
    return p;
  };

  it('retries once on malformed JSON, then succeeds', async () => {
    const p = provider(['not json', '{"summary":"Qh5 is early.","idea":"Nf3 develops.","better_move_san":"Nf3","themes":[]}']);
    const r = await explainMove({ provider: p, level: 'beginner', model: 'm' }, a);
    expect(r.source).toBe('llm');
    expect(p.calls).toBe(2);
  });

  it('degrades to an engine-only explanation after two bad answers', async () => {
    const p = provider(['garbage', '{"summary": 1}']);
    const r = await explainMove({ provider: p, level: 'beginner', model: 'm' }, a);
    expect(r.source).toBe('fallback');
    expect(r.value).toEqual(engineOnlyExplanation(a));
  });

  it('caches by position + move', async () => {
    const store = new Map<string, unknown>();
    const cache = { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) };
    const p = provider(['{"summary":"Qh5 is early.","idea":"Nf3 develops.","better_move_san":"Nf3","themes":[]}']);
    await explainMove({ provider: p, level: 'beginner', model: 'm', cache }, a);
    const r2 = await explainMove({ provider: p, level: 'beginner', model: 'm', cache }, a);
    expect(r2.source).toBe('cache');
    expect(p.calls).toBe(1);
  });

  it('asks for the idea behind counterintuitive engine moves, cached separately', async () => {
    const seen: string[] = [];
    const p = {
      id: 'spy',
      async complete(req: { messages: { content: string }[] }) {
        seen.push(req.messages[1]!.content);
        return '{"summary":"Qh5 is early.","idea":"Nf3 develops.","better_move_san":"Nf3","themes":[]}';
      },
      async listModels() {
        return [];
      },
      async testKey() {
        return { ok: true, message: '' };
      },
    };
    const store = new Map<string, unknown>();
    const cache = { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) };
    await explainMove({ provider: p, level: 'beginner', model: 'm', cache }, a);
    await explainMove({ provider: p, level: 'beginner', model: 'm', cache }, a, ['Sacrifice']);
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toContain('counterintuitive');
    expect(seen[1]).toContain('counterintuitive (Sacrifice)');
    expect(seen[1]).toContain('"engine_idea":["Sacrifice"]');
  });

  it('works end-to-end with the mock provider', async () => {
    const r = await explainMove({ provider: new MockProvider(), level: 'intermediate', model: 'mock' }, a);
    expect(r.source).toBe('llm');
    expect(r.value.better_move_san).toBe('Nf3');
  });
});
