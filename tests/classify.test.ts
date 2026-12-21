import { describe, expect, it } from 'vitest';
import { centipawnLoss, classifyCpLoss, classifyMove, THRESHOLDS, accuracyFromCpLoss } from '../src/coach/classify';
import { parseBestMove, parseInfoLine, scoreToCp, MATE_CP, formatEval } from '../src/engine/uci';

describe('move classification thresholds', () => {
  it.each([
    [0, 'best'],
    [THRESHOLDS.best, 'best'],
    [THRESHOLDS.best + 1, 'good'],
    [THRESHOLDS.good, 'good'],
    [THRESHOLDS.good + 1, 'inaccuracy'],
    [THRESHOLDS.inaccuracy, 'inaccuracy'],
    [THRESHOLDS.inaccuracy + 1, 'mistake'],
    [THRESHOLDS.mistake, 'mistake'],
    [THRESHOLDS.mistake + 1, 'blunder'],
    [900, 'blunder'],
  ] as const)('cp loss %i -> %s', (loss, verdict) => {
    expect(classifyCpLoss(loss)).toBe(verdict);
  });

  it('playing the engine move is always best', () => {
    expect(classifyCpLoss(400, true)).toBe('best');
    expect(classifyMove(50, -300, true)).toEqual({ cpLoss: 0, verdict: 'best' });
  });

  it('centipawn loss is never negative', () => {
    expect(centipawnLoss(20, 80)).toBe(0);
  });

  it('clamps evals so already-decided positions are not blunders', () => {
    // +15 -> +9: still totally winning, capped at "good"
    expect(classifyMove(1500, 900).verdict).toBe('good');
    // Missing mate in 2 but staying +12 is not an error (both clamp to +10)
    expect(classifyMove(MATE_CP - 2, 1200).verdict).toBe('best');
    // -15 -> -20: already lost, clamping gives no loss
    expect(classifyMove(-1500, -2000).verdict).toBe('best');
    // +6 -> +1: a real error even though the mover was winning
    expect(classifyMove(600, 100).verdict).toBe('blunder');
    // going from equal to getting mated IS a blunder
    expect(classifyMove(0, -(MATE_CP - 1)).verdict).toBe('blunder');
  });

  it('accuracy is 100 with no loss and decreases with loss', () => {
    expect(accuracyFromCpLoss([0, 0, 0])).toBe(100);
    expect(accuracyFromCpLoss([300, 300])).toBeLessThan(accuracyFromCpLoss([30, 30]));
  });
});

describe('UCI parsing', () => {
  it('parses info lines with multipv and cp score', () => {
    const l = parseInfoLine('info depth 12 seldepth 18 multipv 2 score cp -35 nodes 1000 nps 1 time 5 pv e7e5 g1f3 b8c6');
    expect(l).toEqual({ multipv: 2, depth: 12, score: { cp: -35 }, pv: ['e7e5', 'g1f3', 'b8c6'] });
  });
  it('parses mate scores and bounds', () => {
    const l = parseInfoLine('info depth 5 score mate -2 upperbound pv h7h6 d8h4');
    expect(l?.score).toEqual({ mate: -2 });
  });
  it('ignores non-pv info', () => {
    expect(parseInfoLine('info string NNUE evaluation using nn.nnue')).toBeNull();
  });
  it('parses bestmove', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestMove('bestmove (none)')).toBeNull();
    expect(parseBestMove('readyok')).toBeUndefined();
  });
  it('maps mate to large cp values, closer mates larger', () => {
    expect(scoreToCp({ mate: 1 })).toBeGreaterThan(scoreToCp({ mate: 3 }));
    expect(scoreToCp({ mate: -1 })).toBeLessThan(scoreToCp({ mate: -3 }));
    expect(formatEval(MATE_CP - 3)).toBe('M3');
    expect(formatEval(-125)).toBe('-1.3');
  });
});
