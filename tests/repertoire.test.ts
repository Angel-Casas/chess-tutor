import { describe, expect, it } from 'vitest';
import {
  conflicts,
  coveredReplies,
  dueLines,
  firstDeviation,
  gradeLine,
  judgeTrainMove,
  moveLabel,
  newLine,
  placeLine,
  playerMoves,
  positionKey,
  replay,
  START_FEN,
  type RepLine,
} from '../src/repertoire/repertoire';
import { schedule, DAY, RELEARN_DELAY } from '../src/drills/srs';

const NOW = 1_800_000_000_000;
const L = (id: string, color: 'w' | 'b', moves: string) => newLine(id, color, id, moves.split(' '), NOW);

const italian = L('italian', 'w', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3');
const vsSicilian = L('alapin', 'w', 'e4 c5 c3');
const vsFrench = L('advance', 'w', 'e4 e6 d4 d5 e5');
const caroKann = L('caro', 'b', 'e4 c6 d4 d5');

describe('replay', () => {
  it('canonicalises SAN and reports the first illegal move', () => {
    const r = replay(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6', 'dxc6', 'O-O']);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.fens).toHaveLength(10);
    expect(replay(['e4', 'e5', 'Ke3'])).toEqual({ ok: false, badIndex: 2 });
  });

  it('position key ignores move counters so transpositions match', () => {
    const a = replay(['Nf3', 'Nf6', 'd4']);
    const b = replay(['d4', 'Nf6', 'Nf3']);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(positionKey(a.fens[3]!)).toBe(positionKey(b.fens[3]!));
  });
});

describe('placeLine', () => {
  const lines = [italian, caroKann];
  it('detects duplicates (prefix of an existing line)', () => {
    expect(placeLine(lines, 'w', ['e4', 'e5', 'Nf3'])).toEqual({ kind: 'duplicate' });
  });
  it('detects a line that extends an existing one', () => {
    expect(placeLine(lines, 'w', [...italian.moves, 'Nf6', 'd4'])).toEqual({ kind: 'extends', lineId: 'italian' });
  });
  it('treats colours separately', () => {
    expect(placeLine(lines, 'b', ['e4', 'e5', 'Nf3'])).toEqual({ kind: 'new' });
  });
});

describe('player moves, conflicts and coverage', () => {
  it('collects the player moves per position across lines', () => {
    const pm = playerMoves([italian, vsSicilian, vsFrench], 'w');
    const start = positionKey(START_FEN);
    expect([...pm.get(start)!.keys()]).toEqual(['e4']);
    expect(pm.get(start)!.get('e4')).toEqual(['italian', 'alapin', 'advance']);
  });

  it('flags positions with two different prepared moves', () => {
    const other = L('scotch', 'w', 'e4 e5 Nf3 Nc6 d4');
    const c = conflicts([italian, other], 'w');
    expect(c).toHaveLength(1);
    expect(c[0]!.moves.sort()).toEqual(['Bc4', 'd4']);
    expect(conflicts([italian, vsSicilian, vsFrench], 'w')).toEqual([]);
  });

  it('lists opponent replies already covered', () => {
    const afterE4 = replay(['e4']);
    if (!afterE4.ok) throw new Error();
    expect(coveredReplies([italian, vsSicilian, vsFrench, caroKann], 'w', afterE4.fens[1]!).sort()).toEqual(['c5', 'e5', 'e6']);
  });
});

describe('training', () => {
  const prepared = playerMoves([italian, vsSicilian], 'w');
  it('accepts the line move', () => {
    expect(judgeTrainMove(italian, 4, 'Bc4', prepared)).toEqual({ kind: 'correct' });
  });
  it('rejects an unprepared move', () => {
    expect(judgeTrainMove(italian, 4, 'Bb5', prepared)).toEqual({ kind: 'wrong', expected: 'Bc4' });
  });
  it('recognises a move prepared in another line for the same position', () => {
    const scotch = L('scotch', 'w', 'e4 e5 Nf3 Nc6 d4');
    expect(judgeTrainMove(italian, 4, 'd4', playerMoves([italian, scotch], 'w'))).toEqual({ kind: 'other_line', expected: 'Bc4' });
  });
  it('grades a run and schedules it with the shared SRS', () => {
    expect(gradeLine(1, 0)).toBe('again');
    expect(gradeLine(0, 1)).toBe('hard');
    expect(gradeLine(0, 0)).toBe('good');
    const once = schedule(italian, 'good', NOW);
    expect(once.due).toBe(NOW + DAY);
    expect(once.moves).toEqual(italian.moves);
    expect(schedule(once, 'again', NOW).due).toBe(NOW + RELEARN_DELAY);
  });
  it('orders due lines: failed first, then by due date, filtered by colour', () => {
    const failed: RepLine = { ...vsFrench, due: NOW - 5, lastGrade: 'again' };
    const later: RepLine = { ...vsSicilian, due: NOW + DAY };
    const list = [italian, later, failed, caroKann];
    expect(dueLines(list, NOW).map((l) => l.id)).toEqual(['advance', 'caro', 'italian']);
    expect(dueLines(list, NOW, 'b').map((l) => l.id)).toEqual(['caro']);
  });
});

describe('firstDeviation', () => {
  const lines = [italian, vsSicilian, vsFrench, caroKann];
  it('finds where you left your preparation', () => {
    expect(firstDeviation('e4 e5 Nf3 Nc6 Bb5 a6'.split(' '), 'w', lines)).toEqual({ kind: 'you', ply: 4, played: 'Bb5', expected: ['Bc4'] });
  });
  it('finds where the opponent left it, with what you had prepared', () => {
    const d = firstDeviation('e4 d5 exd5 Qxd5'.split(' '), 'w', lines);
    expect(d).toMatchObject({ kind: 'opponent', ply: 1, played: 'd5' });
    if (d.kind === 'opponent') expect(d.covered.sort()).toEqual(['c5', 'e5', 'e6']);
  });
  it('reports the end of prep when the game followed it', () => {
    expect(firstDeviation('e4 c5 c3 Nf6 e5'.split(' '), 'w', lines)).toEqual({ kind: 'end_of_prep', ply: 3 });
  });
  it('handles transpositions and the black repertoire', () => {
    expect(firstDeviation('e4 c6 d4 d5 Nc3'.split(' '), 'b', lines)).toEqual({ kind: 'end_of_prep', ply: 4 });
    expect(firstDeviation('e4 e5'.split(' '), 'b', lines)).toEqual({ kind: 'you', ply: 1, played: 'e5', expected: ['c6'] });
    expect(firstDeviation('d4 d5'.split(' '), 'b', lines)).toEqual({ kind: 'opponent', ply: 0, played: 'd4', covered: ['e4'] });
    expect(firstDeviation('e4'.split(' '), 'b', [italian])).toEqual({ kind: 'no_repertoire' });
  });
  it('labels moves', () => {
    expect(moveLabel(0, 'e4')).toBe('1. e4');
    expect(moveLabel(5, 'Bc5')).toBe('3... Bc5');
  });
});
