import { describe, expect, it } from 'vitest';
import type { MoveAnalysis } from '../src/coach/types';
import { gameEvalAt, judgeReplayMove, moveNo, replayStars, replayable, tutorQuestion, turningPoint, GENERIC_QUESTION, REPLAY_QUESTION } from '../src/replay/replay';

const mv = (ply: number, cpLoss: number, evalAfterWhite = 0, extra: Partial<MoveAnalysis> = {}): MoveAnalysis => ({
  ply,
  color: ply % 2 === 0 ? 'w' : 'b',
  san: 'e4',
  uci: 'e2e4',
  fenBefore: '',
  fenAfter: '',
  bestSan: 'd4',
  bestUci: 'd2d4',
  bestLineSan: [],
  replyLineSan: [],
  alternatives: [],
  evalBeforeWhite: 0,
  evalAfterWhite,
  cpLoss,
  verdict: cpLoss > 250 ? 'blunder' : cpLoss > 100 ? 'mistake' : cpLoss > 50 ? 'inaccuracy' : 'best',
  phase: 'middlegame',
  tags: [],
  ...extra,
});

describe('second chance replay', () => {
  it('picks the costliest error as the turning point, earliest on a tie', () => {
    expect(turningPoint([mv(4, 20), mv(10, 300), mv(16, 450), mv(20, 450)])!.ply).toBe(16);
    expect(turningPoint([mv(4, 120), mv(8, 60)])!.ply).toBe(4);
  });

  it('has no turning point in a clean game', () => {
    expect(turningPoint([mv(2, 0), mv(4, 60), mv(6, 99)])).toBeNull();
    expect(turningPoint([])).toBeNull();
  });

  it('lists every replayable moment in game order', () => {
    expect(replayable([mv(20, 300), mv(4, 150), mv(8, 30)]).map((m) => m.ply)).toEqual([4, 20]);
  });

  it('asks for a different move than the game, and a good one', () => {
    const base = { gameUci: 'e2e4' };
    expect(judgeReplayMove({ ...base, isFirst: true, playedUci: 'e2e4', cpLoss: 0 })).toBe('game-move');
    expect(judgeReplayMove({ ...base, isFirst: true, playedUci: 'd2d4', cpLoss: 30 })).toBe('holds');
    expect(judgeReplayMove({ ...base, isFirst: true, playedUci: 'd2d4', cpLoss: 80 })).toBe('fails');
    // Later moves: the game move doesn't matter, inaccuracies are allowed, mistakes are not.
    expect(judgeReplayMove({ ...base, isFirst: false, playedUci: 'e2e4', cpLoss: 0 })).toBe('holds');
    expect(judgeReplayMove({ ...base, isFirst: false, playedUci: 'd2d4', cpLoss: 80 })).toBe('loose');
    expect(judgeReplayMove({ ...base, isFirst: false, playedUci: 'd2d4', cpLoss: 140 })).toBe('fails');
  });

  it('gives stars for finding it alone', () => {
    expect(replayStars({ takeBacks: 0, hints: 0, shown: false })).toBe(3);
    expect(replayStars({ takeBacks: 1, hints: 0, shown: false })).toBe(2);
    expect(replayStars({ takeBacks: 0, hints: 1, shown: false })).toBe(2);
    expect(replayStars({ takeBacks: 1, hints: 1, shown: false })).toBe(1);
    expect(replayStars({ takeBacks: 0, hints: 0, shown: true })).toBe(1);
  });

  it("compares with the game's eval at the same point, from the player's side", () => {
    const game = [mv(1, 0, -50), mv(3, 300, 250), mv(5, 0, 400), mv(7, 0, 600)];
    expect(gameEvalAt(game, 5, 'b')).toEqual({ ply: 5, cp: -400 });
    // The game ended earlier than the replay: use the last move it reached.
    expect(gameEvalAt(game, 15, 'b')).toEqual({ ply: 7, cp: -600 });
    expect(gameEvalAt([], 5, 'w')).toBeNull();
  });

  it('asks a question matched to the mistake', () => {
    expect(tutorQuestion(mv(4, 300, 0, { tags: ['hanging_piece'] }))).toBe(REPLAY_QUESTION.hanging_piece);
    expect(tutorQuestion(mv(4, 300))).toBe(GENERIC_QUESTION);
  });

  it('numbers moves like a scoresheet', () => {
    expect(moveNo(0)).toBe('1.');
    expect(moveNo(35)).toBe('18…');
  });
});
