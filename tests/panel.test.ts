import { describe, expect, it } from 'vitest';
import {
  allowedFor,
  correctRuling,
  demoTurn,
  pickPair,
  pointsFor,
  prettyModel,
  rankFor,
  recordRuling,
  shuffled,
  validateOpening,
  validateText,
  EMPTY_STATS,
  type Candidate,
  type PanelCase,
} from '../src/panel/debate';
import { caseFromMistake } from '../src/panel/cases';
import { suggestRival } from '../src/panel/store';
import type { MoveAnalysis } from '../src/coach/types';
import { extractJson } from '../src/ai/validate';

const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const cand = (san: string, cp: number, line: string[] = [san]): Candidate => ({ san, uci: '', lineSan: line, cp });
const mkCase = (a: number, b: number): PanelCase => ({
  id: 'x',
  source: 'classic',
  title: '',
  subtitle: '',
  fen: FEN,
  candidates: [cand('Bb5', a, ['Bb5', 'a6', 'Ba4']), cand('Bc4', b, ['Bc4', 'Nf6', 'd3'])],
});

describe('model panel', () => {
  it('picks a rival that is clearly but not absurdly worse', () => {
    const pair = pickPair([cand('Bb5', 40), cand('Bc4', 30), cand('d4', -20), cand('Nc3', -400)]);
    expect(pair!.map((c) => c.san)).toEqual(['Bb5', 'd4']);
    expect(pickPair([cand('Bb5', 40)])).toBeNull();
    // nothing in range: the furthest rival
    expect(pickPair([cand('a', 50), cand('b', 45), cand('c', 30)])![1].san).toBe('c');
  });

  it('shuffles sides by the coin', () => {
    const p: [Candidate, Candidate] = [cand('a', 1), cand('b', 0)];
    expect(shuffled(p, 0.1)[0].san).toBe('a');
    expect(shuffled(p, 0.9)[0].san).toBe('b');
  });

  it('rules for the stronger move, or both when it is close', () => {
    expect(correctRuling(mkCase(50, -60))).toBe(0);
    expect(correctRuling(mkCase(-60, 50))).toBe(1);
    expect(correctRuling(mkCase(30, 10))).toBe('both');
  });

  it('scores rulings and keeps the tutor record', () => {
    expect(pointsFor(true, true)).toBe(3);
    expect(pointsFor(true, false)).toBe(2);
    expect(pointsFor(false, true)).toBe(-1);
    expect(pointsFor(false, false)).toBe(0);
    const c = mkCase(80, -40);
    const r1 = recordRuling(EMPTY_STATS, c, ['m1', 'm2'], 1, true);
    expect(r1.right).toBe(false);
    expect(r1.stats.points).toBe(0); // never below zero
    expect(r1.stats.models.m2).toEqual({ argued: 1, right: 0, persuaded: 1, fooled: 1 });
    expect(r1.stats.models.m1).toEqual({ argued: 1, right: 1, persuaded: 0, fooled: 0 });
    const r2 = recordRuling(r1.stats, c, ['m1', 'm2'], 0, false);
    expect(r2.stats).toMatchObject({ points: 2, rulings: 2, correct: 1, streak: 1, bestStreak: 1, judged: ['x'] });
  });

  it('ranks by points', () => {
    expect(rankFor(0).title).toBe('Clerk of the Court');
    expect(rankFor(0).next).toEqual({ title: 'Juror', at: 8 });
    expect(rankFor(45).title).toBe('Judge');
    expect(rankFor(500).next).toBeNull();
  });

  it('drops sentences that mention moves outside the two lines', () => {
    const allowed = allowedFor(mkCase(0, 0));
    const ok = validateOpening({ headline: 'Bb5 pins the pressure', argument: 'Bb5 hits the knight. After a6 Ba4 I keep the pin. Then Qxf7 mates.' }, allowed);
    expect(ok!.value.argument).toBe('Bb5 hits the knight. After a6 Ba4 I keep the pin.');
    expect(ok!.dropped).toEqual(['Qxf7']);
    expect(validateOpening({ headline: 'x', argument: 'Qxf7 wins.' }, allowed)).toBeNull();
    expect(validateOpening({ headline: '', argument: 'fine' }, allowed)).toBeNull();
    expect(validateText('rebuttal', { rebuttal: 'Bc4 allows Nf6.' }, allowed)!.value.rebuttal).toBe('Bc4 allows Nf6.');
    expect(validateText('answer', { nope: 1 }, allowed)).toBeNull();
  });

  it('demo tutors produce valid, verified turns', () => {
    const c = mkCase(10, -50);
    const allowed = allowedFor(c);
    const a = { name: 'A', move: 'Bb5', line: ['Bb5', 'a6', 'Ba4'] };
    const b = { name: 'B', move: 'Bc4', line: ['Bc4', 'Nf6', 'd3'] };
    for (let seed = 0; seed < 3; seed++) {
      expect(validateOpening(extractJson(demoTurn('opening', a, b, seed)), allowed)!.dropped).toEqual([]);
      expect(validateText('rebuttal', extractJson(demoTurn('rebuttal', a, b, seed)), allowed)).not.toBeNull();
      expect(validateText('answer', extractJson(demoTurn('answer', a, b, seed)), allowed)).not.toBeNull();
    }
  });

  it('turns your mistake into a case with your move on trial', () => {
    const m = {
      ply: 4,
      color: 'w',
      san: 'Bc4',
      uci: 'f1c4',
      fenBefore: FEN,
      fenAfter: '',
      bestSan: 'Bb5',
      bestUci: 'f1b5',
      bestLineSan: ['Bb5', 'a6'],
      replyLineSan: ['Nf6'],
      alternatives: [],
      evalBeforeWhite: 40,
      evalAfterWhite: -80,
      cpLoss: 120,
      verdict: 'mistake',
      phase: 'opening',
      tags: [],
    } as unknown as MoveAnalysis;
    const c = caseFromMistake('g1', m, 'Stockfish 5', 0.9)!;
    expect(c.title).toBe('Your move 3.Bc4 is on trial');
    expect(c.candidates[c.playedIndex!].san).toBe('Bc4');
    expect(c.candidates[c.playedIndex!].lineSan).toEqual(['Bc4', 'Nf6']);
    expect(correctRuling(c)).toBe(c.playedIndex === 0 ? 1 : 0);
    expect(caseFromMistake('g1', { ...m, uci: 'f1b5' }, 'x', 0)).toBeNull();
  });

  it('names models readably and seats a rival from another family', () => {
    expect(prettyModel('deepseek-chat')).toBe('DeepSeek Chat');
    expect(prettyModel('openai/gpt-4o-mini')).toBe('GPT 4o Mini');
    expect(suggestRival('deepseek-chat', ['deepseek-reasoner', 'gpt-4o-mini', 'claude-3-5-haiku'])).toBe('gpt-4o-mini');
    expect(suggestRival('gpt-4o-mini', ['gpt-4.1', 'claude-3-5-haiku-20241022'])).toBe('claude-3-5-haiku-20241022');
    expect(suggestRival('x', [])).toBeNull();
  });
});
