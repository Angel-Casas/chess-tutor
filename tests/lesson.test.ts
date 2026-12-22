import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { buildLesson, explanationSteps, netLoss, paginate, shouldStop, STEP_CHARS, threatsFrom } from '../src/coach/lesson';
import { playSanLine } from '../src/game/chessUtil';
import { linkWords, type LinkContext } from '../src/coach/links';
import type { MoveAnalysis } from '../src/coach/types';

const at = (moves: string) => {
  const c = new Chess();
  for (const m of moves.split(' ')) c.move(m);
  return c.fen();
};
const BEFORE = at('e4 e5 Nf3 Nc6 Bc4 Nd4');
const AFTER = at('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5');

const bait = (extra: Partial<MoveAnalysis> = {}): MoveAnalysis => ({
  ply: 6,
  color: 'w',
  san: 'Nxe5',
  uci: 'f3e5',
  fenBefore: BEFORE,
  fenAfter: AFTER,
  bestSan: 'Nxd4',
  bestUci: 'f3d4',
  bestLineSan: ['Nxd4', 'exd4', 'O-O'],
  replyLineSan: ['Qg5', 'Nxf7', 'Qxg2', 'Rf1', 'Qxe4+', 'Be2', 'Nf3#'],
  alternatives: [],
  evalBeforeWhite: 118,
  evalAfterWhite: -66,
  cpLoss: 184,
  verdict: 'mistake',
  phase: 'opening',
  tags: ['opening_phase'],
  ...extra,
});

describe('when the coach stops the game', () => {
  it('waits for costlier mistakes from newer players', () => {
    expect(shouldStop(bait(), 'apprentice')).toBe(false);
    expect(shouldStop(bait(), 'regular')).toBe(true);
    expect(shouldStop(bait({ cpLoss: 300, verdict: 'blunder' }), 'apprentice')).toBe(true);
  });
  it('never stops for a move that is not a mistake', () => {
    expect(shouldStop(bait({ cpLoss: 300, verdict: 'good' }), 'grandmaster')).toBe(false);
    expect(shouldStop(null, 'expert')).toBe(false);
  });
});

describe('lesson steps', () => {
  const steps = buildLesson(bait());
  it('shows the reply, what it attacks, where it leads and the better move', () => {
    expect(steps).toHaveLength(4);
    expect(steps[1]!.text).toContain('your knight on e5');
    expect(steps[1]!.arrows).toEqual([
      { from: 'g5', to: 'e5', kind: 'threat' },
      { from: 'g5', to: 'g2', kind: 'threat' },
    ]);
    expect(steps[2]!.text).toContain('checkmate');
    expect(steps[2]!.hot).toEqual(['e1']);
    expect(steps[2]!.play).toHaveLength(6);
    expect(steps[3]!.text).toBe('Better was Nxd4. It takes the knight, and you are slightly better.');
    expect(steps[3]!.arrows).toEqual([{ from: 'f3', to: 'd4', kind: 'better' }]);
  });
  it('keeps every step short enough to read without scrolling', () => {
    for (const s of steps) expect(s.text.length).toBeLessThanOrEqual(STEP_CHARS);
  });
  it('makes no claim about lost material while the last capture can be taken back', () => {
    const s = buildLesson(bait({ replyLineSan: ['Nxc2+', 'Qxc2', 'Qg5'] }));
    expect(s.some((x) => x.text.includes('given up'))).toBe(false);
  });
});

describe('reading the board', () => {
  it('finds undefended and more valuable targets only', () => {
    expect(threatsFrom(at('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5'), 'g5', 'w').map((t) => t.square)).toEqual(['e5', 'g2']);
    expect(threatsFrom(at('e4 e5 Nf3 Nc6'), 'c6', 'w')).toEqual([]);
  });
  it('cancels equal trades', () => {
    expect(netLoss(playSanLine(BEFORE, ['Nxd4', 'exd4']), 'w')).toBeNull();
    expect(netLoss(playSanLine(at('e4 e5 Nf3 Nc6'), ['Nxe5', 'Nxe5']), 'w')).toBe('a knight for a pawn');
  });
});

describe('AI text', () => {
  it('is cut at sentence ends and never at a move number', () => {
    expect(paginate('One idea. After 12. Nf3 you hold. Then castle.', 34)).toEqual(['One idea. After 12. Nf3 you hold.', 'Then castle.']);
    const long = paginate('word '.repeat(80));
    expect(long.length).toBeGreaterThan(1);
    for (const p of long) expect(p.length).toBeLessThanOrEqual(STEP_CHARS);
  });
  it('keeps all the words', () => {
    const e = { summary: 'The pawn was bait. Black hits two things.', idea: 'Trade knights first! Then castle.', better_move_san: 'Nxd4', themes: [] };
    const s = explanationSteps(bait(), e);
    expect(s.map((x) => x.text).join(' ')).toBe(`${e.summary} ${e.idea}`);
    expect(s[s.length - 1]!.fen).toBe(BEFORE);
  });
});

describe('words tied to the board', () => {
  const show = (text: string, ctx: Partial<LinkContext> = {}) =>
    linkWords(text, { fen: AFTER, endFen: AFTER, me: 'w', ...ctx }).map((l) => `${text.slice(l.start, l.end)}=${l.square}${l.ray ? `:${l.ray.from}${l.ray.to}` : ''}`);
  const step = (i: number, a = bait()) => {
    const s = buildLesson(a)[i]!;
    return s.links!.map((l) => `${s.text.slice(l.start, l.end)}=${l.square}${l.ray ? `:${l.ray.from}${l.ray.to}` : ''}${l.ply ? `@${l.ply}` : ''}`);
  };

  it('links the mistake, the reply and what it attacks, and the better move', () => {
    expect(step(0)).toEqual(['Nxe5=e5']);
    expect(step(1)).toEqual(['queen=g5', 'knight on e5=e5:g5e5', 'pawn on g2=g2:g5g2']);
    expect(step(3)).toEqual(['Nxd4=f3:f3d4', 'knight=d4']);
  });
  it('gives each piece its own colour', () => {
    const tones = buildLesson(bait())[1]!.links!.map((l) => l.tone);
    expect(tones).toEqual(['foe', 'mine', 'mine2']);
  });
  it('ties each move of a line to the moment the board plays it, and mate to the king', () => {
    expect(step(2)).toEqual(['Nxf7=f7:e5f7@1', 'Qxg2=g2:g5g2@2', 'Rf1=f1:h1f1@3', 'Qxe4+=e4:g2e4@4', 'Be2=e2:c4e2@5', 'Nf3#=f3:d4f3@6', 'checkmate=e1:f3e1']);
  });
  it('leaves words plain when they could mean more than one piece', () => {
    expect(show('Your rook is passive.')).toEqual([]);
    expect(show('The queen is strong.')).toEqual([]);
    expect(show('It costs a pawn.')).toEqual([]);
    expect(show('Your king safety matters more than a knight fork.')).toEqual([]);
  });
  it('checks what stands on a square before linking a piece there', () => {
    expect(show('Your knight on e5 is loose.')).toEqual(['knight on e5=e5']);
    expect(show('Your bishop on e5 is loose.')).toEqual([]);
    expect(show('Black’s knight on e5 is loose.')).toEqual([]);
    expect(show('Your knight on d4 is loose.')).toEqual([]);
  });
  it('knows whose piece is meant', () => {
    expect(show('Your queen watches Black’s queen, and their king is safe.')).toEqual(['queen=d1', 'queen=d8', 'king=e8']);
    const black = linkWords('Your queen is active.', { fen: AFTER, endFen: AFTER, me: 'b' });
    expect(black.map((l) => [l.square, l.tone])).toEqual([['d8', 'mine']]);
  });
  it('links legal moves and squares, and nothing impossible', () => {
    expect(show('Black plays Qg5 and eyes d5.')).toEqual(['Qg5=d8:d8g5', 'd5=d5']);
    expect(show('Qh1 wins.')).toEqual([]);
  });
  it('links AI explanations too', () => {
    const e = { summary: 'Your knight took a poisoned pawn.', idea: 'With Nxd4 you trade the knight on d4. Your king castles next.', better_move_san: 'Nxd4', themes: [] };
    const all = explanationSteps(bait(), e).flatMap((s) => s.links!.map((l) => `${s.text.slice(l.start, l.end)}=${l.square}`));
    expect(all).toEqual(['Nxd4=f3', 'knight on d4=d4', 'king=e1']);
  });
});
