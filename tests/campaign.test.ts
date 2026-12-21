import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { ACTS, CHAPTERS, chapterMoves } from '../src/campaign/story';
import { chapterState, duelOutcome, EMPTY_PROGRESS, nextChapter, recordResult, replayFrom, sealsFor, totalSeals } from '../src/campaign/progress';
import { sanitizeNarration, validateNarration } from '../src/campaign/narrator';
import { OPENINGS } from '../src/game/openings';

describe('campaign story data', () => {
  it('has unique ids, numbered in order, each in a known act', () => {
    expect(new Set(CHAPTERS.map((c) => c.id)).size).toBe(CHAPTERS.length);
    CHAPTERS.forEach((c, i) => expect(c.number).toBe(i + 1));
    for (const c of CHAPTERS) expect(ACTS.some((a) => a.id === c.act)).toBe(true);
  });

  it('every walk is legal and names a bundled opening', () => {
    for (const c of CHAPTERS) {
      const t = c.trial;
      if (t.kind !== 'walk') continue;
      expect(() => replayFrom(t.moves)).not.toThrow();
      expect(OPENINGS.some((o) => o.name === t.opening), t.opening).toBe(true);
      // The player's side makes the last move, so the walk ends on the player's move.
      expect((t.moves.length - 1) % 2 === 0).toBe(t.side === 'w');
    }
  });

  it('every combination is legal, starts on the player’s move and ends in checkmate', () => {
    for (const c of CHAPTERS) {
      if (c.trial.kind !== 'combo') continue;
      const g = new Chess();
      for (const m of c.trial.prelude) g.move(m);
      expect(g.turn(), c.id).toBe(c.trial.side);
      for (const m of c.trial.solution) g.move(m);
      expect(g.isCheckmate(), c.id).toBe(true);
      expect(c.trial.hints.length, c.id).toBeGreaterThanOrEqual(Math.ceil(c.trial.solution.length / 2));
      // Captions point at plies inside the prelude.
      for (const k of Object.keys(c.trial.captions ?? {})) expect(Number(k)).toBeLessThan(c.trial.prelude.length);
    }
  });

  it('hints never give the move away', () => {
    for (const c of CHAPTERS) {
      if (c.trial.kind === 'walk') continue;
      const moves = c.trial.kind === 'combo' ? c.trial.solution.map((m) => m.replace(/[+#]/g, '')) : [];
      for (const h of c.trial.hints) for (const m of moves) if (/[A-Z]/.test(m[0]!) || m.includes('x')) expect(h.includes(m), `${c.id}: ${h}`).toBe(false);
    }
  });

  it('duel positions are legal and the player moves first', () => {
    for (const c of CHAPTERS) {
      if (c.trial.kind !== 'duel') continue;
      const g = c.trial.fen ? new Chess(c.trial.fen) : new Chess();
      expect(g.turn()).toBe(c.trial.side);
    }
  });
});

describe('campaign progress', () => {
  it('opens chapters in order', () => {
    expect(chapterState(EMPTY_PROGRESS, CHAPTERS[0]!.id)).toBe('open');
    expect(chapterState(EMPTY_PROGRESS, CHAPTERS[1]!.id)).toBe('locked');
    const p = recordResult(EMPTY_PROGRESS, CHAPTERS[0]!.id, 2, 1);
    expect(chapterState(p, CHAPTERS[0]!.id)).toBe('done');
    expect(chapterState(p, CHAPTERS[1]!.id)).toBe('open');
    expect(chapterState(p, CHAPTERS[2]!.id)).toBe('locked');
    expect(nextChapter(p)?.id).toBe(CHAPTERS[1]!.id);
  });

  it('keeps the best seals and the first completion time', () => {
    let p = recordResult(EMPTY_PROGRESS, 'mad-queen', 3, 10);
    p = recordResult(p, 'mad-queen', 1, 20);
    expect(p.chapters['mad-queen']).toEqual({ seals: 3, completedAt: 10 });
    expect(totalSeals(p)).toBe(3);
  });

  it('scores trials', () => {
    const walk = CHAPTERS.find((c) => c.trial.kind === 'walk')!.trial;
    expect(sealsFor(walk, { misses: 0 })).toBe(3);
    expect(sealsFor(walk, { misses: 2 })).toBe(2);
    expect(sealsFor(walk, { misses: 5 })).toBe(1);
    const mate = CHAPTERS.find((c) => c.trial.kind === 'duel' && c.trial.goal === 'mate')!.trial;
    expect(sealsFor(mate, { movesUsed: 12 })).toBe(3);
    expect(sealsFor(mate, { movesUsed: 22 })).toBe(2);
    expect(sealsFor(mate, { movesUsed: 30 })).toBe(1);
    const survive = CHAPTERS.find((c) => c.trial.kind === 'duel' && c.trial.goal === 'survive')!.trial;
    expect(sealsFor(survive, { result: 'win' })).toBe(3);
    expect(sealsFor(survive, { result: 'draw' })).toBe(2);
  });

  it('reads duel outcomes from the player’s side', () => {
    const mated = new Chess();
    for (const m of ['f3', 'e5', 'g4', 'Qh4#']) mated.move(m);
    expect(duelOutcome(mated, 'w')?.result).toBe('loss');
    expect(duelOutcome(mated, 'b')?.result).toBe('win');
    expect(duelOutcome(new Chess(), 'w')).toBeNull();
    expect(duelOutcome(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), 'w')?.result).toBe('draw');
  });
});

describe('campaign narrator', () => {
  const opera = CHAPTERS.find((c) => c.id === 'opera')!;

  it('accepts a narration and rejects junk', () => {
    expect(validateNarration({ narration: 'Bonsoir, sit down and watch.' })?.text).toBe('Bonsoir, sit down and watch.');
    expect(validateNarration({ narration: 'hi' })).toBeNull();
    expect(validateNarration({ text: 'wrong key here at all' })).toBeNull();
  });

  it('drops sentences with moves that are not in the chapter', () => {
    const r = sanitizeNarration({ text: 'Morphy played Qb3 early. Then came Nf7, a fantasy. What a night.' }, chapterMoves(opera));
    expect(r?.value.text).toBe('Morphy played Qb3 early. What a night.');
    expect(r?.dropped).toEqual(['Nf7']);
  });

  it('never lets a hint give the answer away', () => {
    expect(sanitizeNarration({ text: 'What does the rook want? Perhaps Rxd7.' }, [], 'Rxd7')?.value.text).toBe('What does the rook want?');
    expect(sanitizeNarration({ text: 'Play Rxd7.' }, [], 'Rxd7')).toBeNull();
    expect(sanitizeNarration({ text: 'What is pinned on d7, and how many times?' }, [], 'Rxd7')?.value.text).toBe('What is pinned on d7, and how many times?');
  });
});
