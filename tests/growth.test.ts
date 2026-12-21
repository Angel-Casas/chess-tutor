import { describe, expect, it } from 'vitest';
import type { MoveAnalysis, WeaknessTag } from '../src/coach/types';
import type { Verdict } from '../src/coach/classify';
import {
  buildGrowth,
  buildHeatmap,
  buildRings,
  cleanStreak,
  gameStats,
  milestones,
  skillGains,
  weekStart,
  type GrowthGame,
} from '../src/growth/metrics';
import { fallbackLetter, letterInput, validateLetter, writeLetter } from '../src/growth/letter';
import { sampleGames } from '../src/growth/sample';
import type { AIProvider } from '../src/ai/provider';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 21, 12).getTime(); // Monday

function mv(over: Partial<MoveAnalysis> = {}): MoveAnalysis {
  return {
    ply: 0,
    color: 'w',
    san: 'e4',
    uci: 'e2e4',
    fenBefore: '8/8/8/8/8/8/8/8 w - - 0 1',
    fenAfter: '8/8/8/8/8/8/8/8 b - - 0 1',
    bestSan: 'd4',
    bestUci: 'd2d4',
    bestLineSan: [],
    replyLineSan: [],
    alternatives: [],
    evalBeforeWhite: 0,
    evalAfterWhite: 0,
    cpLoss: 0,
    verdict: 'best',
    phase: 'middlegame',
    tags: [],
    ...over,
  };
}

/** A game of `n` moves with the given errors (verdict + tags + destination square). */
function game(id: string, at: number, n: number, errors: { verdict?: Verdict; tags?: WeaknessTag[]; to?: string; phase?: MoveAnalysis['phase'] }[] = [], opts: Partial<GrowthGame> = {}): GrowthGame {
  const moves = Array.from({ length: n }, (_, i) => {
    const e = errors[i];
    return e
      ? mv({ verdict: e.verdict ?? 'mistake', cpLoss: 200, tags: e.tags ?? [], uci: `a1${e.to ?? 'e4'}`, phase: e.phase ?? 'middlegame' })
      : mv({ phase: i < 5 ? 'opening' : 'middlegame' });
  });
  return { id, at, accuracy: 70, playerColor: 'w', moves, ...opts };
}

describe('weekStart', () => {
  it('returns local Monday midnight', () => {
    const wed = new Date(2026, 11, 23, 15, 30).getTime();
    const d = new Date(weekStart(wed));
    expect(d.getDay()).toBe(1);
    expect(d.getDate()).toBe(21);
    expect(d.getHours()).toBe(0);
    expect(weekStart(new Date(2026, 11, 27, 23).getTime())).toBe(weekStart(wed)); // Sunday
  });
});

describe('buildRings', () => {
  it('has one ring per week including quiet weeks, oldest first', () => {
    const s = [game('a', NOW - 20 * DAY, 10), game('b', NOW - 19 * DAY, 10), game('c', NOW, 10, [], { accuracy: 90 })].map(gameStats);
    const rings = buildRings(s, NOW);
    expect(rings).toHaveLength(4);
    expect(rings[0]!.games).toBe(2);
    expect(rings[1]!.games).toBe(0);
    expect(rings[1]!.accuracy).toBeNull();
    expect(rings[3]!.accuracy).toBe(90);
    expect(rings[3]!.cleanGames).toBe(1);
  });
  it('is empty without games', () => {
    expect(buildRings([], NOW)).toEqual([]);
  });
});

describe('skillGains', () => {
  it('reports fewer hanging pieces as a positive gain with a sentence', () => {
    const early = Array.from({ length: 5 }, (_, i) => game(`e${i}`, NOW - (50 - i) * DAY, 20, [{ tags: ['hanging_piece'] }, { tags: ['hanging_piece'] }], { accuracy: 60 }));
    const late = Array.from({ length: 5 }, (_, i) => game(`l${i}`, NOW - (5 - i) * DAY, 20, [{ tags: ['hanging_piece'] }], { accuracy: 75 }));
    const gains = skillGains([...early, ...late].map(gameStats));
    const safety = gains.find((g) => g.id === 'safety')!;
    expect(safety.then).toBeCloseTo(10);
    expect(safety.now).toBeCloseTo(5);
    expect(safety.gain).toBeCloseTo(0.5);
    expect(safety.sentence).toContain('50% less often');
    const acc = gains.find((g) => g.id === 'accuracy')!;
    expect(acc.then).toBe(60);
    expect(acc.now).toBe(75);
    expect(acc.sentence).toBe('Your accuracy rose from 60% to 75%.');
    expect(safety.series).toHaveLength(10);
  });
  it('needs at least four games', () => {
    const gains = skillGains([game('a', NOW, 30)].map(gameStats));
    expect(gains.every((g) => g.gain === null)).toBe(true);
  });
  it('does not trust a rate built on too few moves', () => {
    const gs = Array.from({ length: 4 }, (_, i) => game(`g${i}`, NOW - i * DAY, 20));
    const endgame = skillGains(gs.map(gameStats)).find((g) => g.id === 'endgame')!;
    expect(endgame.then).toBeNull();
    expect(endgame.sentence).toContain('Not enough endgame moves');
  });
});

describe('streaks and milestones', () => {
  it('counts games in a row without a blunder', () => {
    const s = [
      game('a', NOW - 5 * DAY, 10),
      game('b', NOW - 4 * DAY, 10),
      game('c', NOW - 3 * DAY, 10, [{ verdict: 'blunder' }]),
      game('d', NOW - 2 * DAY, 10, [{ verdict: 'mistake' }]),
    ].map(gameStats);
    expect(cleanStreak(s)).toEqual({ current: 1, best: 2 });
  });
  it('earns skill honours and shows progress on the rest', () => {
    const s = [game('a', NOW - 2 * DAY, 25, [{ tags: ['hanging_piece'] }], { accuracy: 85 }), game('b', NOW, 25, [], { accuracy: 92 })].map(gameStats);
    const ms = milestones(s, { puzzleReps: 30, puzzlesMastered: 0, linesLearned: 2 });
    const by = (id: string) => ms.find((m) => m.id === id)!;
    expect(by('first').earnedAt).toBe(NOW - 2 * DAY);
    expect(by('sharp').earnedAt).toBe(NOW - 2 * DAY);
    expect(by('master').earnedAt).toBe(NOW);
    expect(by('spotless').earnedAt).toBe(NOW);
    expect(by('nothing-hangs').earnedAt).toBeNull();
    expect(by('nothing-hangs').progress).toEqual([1, 5]);
    expect(by('drills').earnedAt).toBe(0);
    expect(by('repertoire').progress).toEqual([2, 5]);
  });
});

describe('buildHeatmap', () => {
  it('marks the destination square and flips Black games so your side is at the bottom', () => {
    const w = game('w', NOW, 3, [{ to: 'g2' }]);
    const b = game('b', NOW, 3, [{ to: 'g7' }], { playerColor: 'b' });
    const map = buildHeatmap([w, b]);
    expect(map.total).toBe(2);
    expect(map.cells[1 * 8 + 6]!).toHaveLength(2); // g2 from your side
    expect(map.max).toBe(2);
  });
  it('filters by tag and ignores inaccuracies', () => {
    const g = game('g', NOW, 4, [{ to: 'e4', tags: ['king_safety'] }, { to: 'd4', tags: ['hanging_piece'] }, { to: 'c4', verdict: 'inaccuracy' }]);
    expect(buildHeatmap([g]).total).toBe(2);
    expect(buildHeatmap([g], 'king_safety').total).toBe(1);
  });
  it('writes insights about where mistakes cluster', () => {
    const errs = Array.from({ length: 6 }, () => ({ to: 'g6' }));
    const map = buildHeatmap([game('g', NOW, 6, errs)]);
    expect(map.insights.join(' ')).toContain('kingside');
    expect(map.insights.join(' ')).toContain("opponent's half");
    expect(map.insights.join(' ')).toContain('g6');
  });
});

describe('coach letter', () => {
  const report = buildGrowth(sampleGames(NOW), { puzzleReps: 0, puzzlesMastered: 0, linesLearned: 0 }, NOW);
  const input = letterInput(report, NOW);

  it('sample games show real improvement', () => {
    expect(report.headline).not.toBeNull();
    expect(input.accuracy_now!).toBeGreaterThan(input.accuracy_when_started!);
    expect(report.rings.length).toBeGreaterThanOrEqual(10);
  });
  it('rejects letters that mention moves', () => {
    expect(validateLetter({ greeting: 'Hi', body: 'Play Nf3 more.', focus: 'Scan.' })).toBeNull();
    expect(validateLetter({ greeting: 'Hi', body: 'You improved.', focus: 'Scan checks.' })).not.toBeNull();
  });
  it('falls back to a letter written from the numbers', async () => {
    const r = await writeLetter({ provider: null, level: 'intermediate', model: 'm' }, input, 0);
    expect(r.source).toBe('fallback');
    expect(r.letter.body).toContain('%');
    expect(fallbackLetter(input).focus.length).toBeGreaterThan(10);
  });
  it('uses and caches a valid AI letter', async () => {
    const store = new Map<string, unknown>();
    const cache = { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) };
    let calls = 0;
    const provider = {
      complete: async () => {
        calls++;
        return '{"greeting":"Well played.","body":"Your accuracy rose.","focus":"Check every capture."}';
      },
    } as unknown as AIProvider;
    const deps = { provider, level: 'beginner' as const, model: 'x', cache };
    expect((await writeLetter(deps, input, 1)).source).toBe('llm');
    expect((await writeLetter(deps, input, 1)).source).toBe('cache');
    expect(calls).toBe(1);
  });
});
