import { describe, expect, it } from 'vitest';
import { DAY, RELEARN_DELAY, duePuzzles, gradeFor, judgeAnswer, puzzlesFromAnalyses, schedule, START_EASE, type Puzzle } from '../src/drills/srs';
import type { MoveAnalysis } from '../src/coach/types';
import type { Verdict } from '../src/coach/classify';

const NOW = 1_800_000_000_000;

const move = (ply: number, verdict: Verdict, extra: Partial<MoveAnalysis> = {}): MoveAnalysis => ({
  ply,
  color: 'w',
  san: 'Qh5',
  uci: 'd1h5',
  fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  fenAfter: 'x',
  bestSan: 'Nf3',
  bestUci: 'g1f3',
  bestLineSan: ['Nf3'],
  replyLineSan: [],
  alternatives: [],
  evalBeforeWhite: 40,
  evalAfterWhite: -250,
  cpLoss: 290,
  verdict,
  phase: 'opening',
  tags: ['opening_phase'],
  ...extra,
});

describe('puzzle generation', () => {
  it('creates one puzzle per mistake or blunder, skipping existing ones', () => {
    const analyses = [
      { gameId: 'g1', createdAt: 1, moves: [move(0, 'best'), move(2, 'blunder'), move(4, 'inaccuracy'), move(6, 'mistake')] },
      { gameId: 'g2', createdAt: 2, moves: [move(1, 'blunder', { color: 'b' })] },
    ];
    const ps = puzzlesFromAnalyses(analyses, new Set(['g2:1']), NOW);
    expect(ps.map((p) => p.id)).toEqual(['g1:2', 'g1:6']);
    expect(ps[0]).toMatchObject({ due: NOW, interval: 0, ease: START_EASE, reps: 0, tags: ['opening_phase'] });
  });
});

describe('puzzle quality', () => {
  it('skips positions that were already lost for the mover', () => {
    const lost = [{ gameId: 'g', createdAt: 0, moves: [move(2, 'blunder', { evalBeforeWhite: -600 }), move(5, 'blunder', { color: 'b', evalBeforeWhite: 700 })] }];
    expect(puzzlesFromAnalyses(lost, new Set(), NOW)).toEqual([]);
  });
});

describe('spaced repetition scheduling', () => {
  const base = puzzlesFromAnalyses([{ gameId: 'g', createdAt: 0, moves: [move(2, 'blunder')] }], new Set(), NOW)[0]!;

  it('grows the interval 1 → 3 → ~7.5 days on repeated success', () => {
    const r1 = schedule(base, 'good', NOW);
    expect(r1.interval).toBe(1);
    expect(r1.due).toBe(NOW + DAY);
    const r2 = schedule(r1, 'good', r1.due);
    expect(r2.interval).toBe(3);
    const r3 = schedule(r2, 'good', r2.due);
    expect(r3.interval).toBe(Math.round(3 * START_EASE));
  });

  it('a failure resets the card, lowers ease and brings it back in 10 minutes', () => {
    const r = schedule(schedule(schedule(base, 'good', NOW), 'good', NOW), 'again', NOW);
    expect(r).toMatchObject({ interval: 0, reps: 0, lapses: 1, due: NOW + RELEARN_DELAY });
    expect(r.ease).toBeCloseTo(START_EASE - 0.2);
  });

  it('hard grows slowly and lowers ease, never below the minimum', () => {
    let p: Puzzle = schedule(base, 'good', NOW);
    for (let i = 0; i < 20; i++) p = schedule(p, 'hard', NOW);
    expect(p.ease).toBe(1.3);
    expect(p.interval).toBeGreaterThanOrEqual(1);
  });

  it('lists due puzzles, failed ones first, optionally by tag', () => {
    const a = { ...base, id: 'a', due: NOW - 5 * DAY };
    const b = { ...base, id: 'b', due: NOW - DAY, lastGrade: 'again' as const };
    const c = { ...base, id: 'c', due: NOW + DAY };
    const d = { ...base, id: 'd', due: NOW - 2 * DAY, tags: ['hanging_piece' as const] };
    expect(duePuzzles([a, b, c, d], NOW).map((p) => p.id)).toEqual(['b', 'a', 'd']);
    expect(duePuzzles([a, b, c, d], NOW, 'hanging_piece').map((p) => p.id)).toEqual(['d']);
  });
});

describe('answer judging (engine is the judge)', () => {
  const p = puzzlesFromAnalyses([{ gameId: 'g', createdAt: 0, moves: [move(2, 'blunder')] }], new Set(), NOW)[0]!;
  it('accepts the engine move', () => {
    expect(judgeAnswer(p, 'g1f3', null)).toEqual({ correct: true, cpLoss: 0 });
  });
  it('accepts another move that is nearly as good', () => {
    expect(judgeAnswer(p, 'b1c3', 10).correct).toBe(true);
  });
  it('rejects a move that loses too much, or that was not evaluated', () => {
    expect(judgeAnswer(p, 'd1h5', -250)).toEqual({ correct: false, cpLoss: 290 });
    expect(judgeAnswer(p, 'a2a3', null).correct).toBe(false);
  });
  it('uses the mover point of view for Black', () => {
    const black = { ...p, move: { ...p.move, color: 'b' as const, evalBeforeWhite: -300 } };
    expect(judgeAnswer(black, 'x', 280).correct).toBe(true);
    expect(judgeAnswer(black, 'x', 0).correct).toBe(false);
  });
  it('grades: clean solve good, hint or retry hard, failure again', () => {
    expect(gradeFor(true, false, 1)).toBe('good');
    expect(gradeFor(true, true, 1)).toBe('hard');
    expect(gradeFor(true, false, 2)).toBe('hard');
    expect(gradeFor(false, false, 2)).toBe('again');
  });
});

describe('Maia rarity for engine ideas', () => {
  it('leaves out ideas most players find, and puts the rarest new ideas first', async () => {
    const { duePuzzles, COMMON_HUMAN_P } = await import('../src/drills/srs');
    const base = { gameId: 'g', createdAt: 0, tags: [], due: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0 } as const;
    const mk = (id: string, p?: number) =>
      ({ ...base, id, kind: 'idea', ideas: ['quiet_move'], move: {} as never, human: p === undefined ? undefined : { p, elo: 1500, topUci: 'e2e4' } }) as never;
    const list = [mk('a', 0.2), mk('b', 0.02), mk('c', COMMON_HUMAN_P + 0.1), mk('d')];
    expect(duePuzzles(list, 1, { kind: 'idea' }).map((p: { id: string }) => p.id)).toEqual(['b', 'a', 'd']);
    expect(duePuzzles(list, 1, { kind: 'idea', includeCommon: true }).map((p: { id: string }) => p.id)).toContain('c');
  });
});
