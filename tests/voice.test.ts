import { describe, expect, it } from 'vitest';
import { engineMoveSpeech, sanToSpeech, textToSpeech, verdictSpeech } from '../src/voice/speech';
import { parseAlternatives, parseSpoken } from '../src/voice/listen';
import type { MoveAnalysis } from '../src/coach/types';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
// Italian after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6: White can castle, Ng5, Nxe5, d4...
const ITALIAN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
// Knights on b1 and f3 can both reach d2 (after d3 and Be2... simplified position).
const TWO_KNIGHTS = 'rnbqkbnr/pppppppp/8/8/8/3P1N2/PPP1PPPP/RNBQKB1R w KQkq - 0 1';
// White pawn on e7 ready to promote, kings far away.
const PROMO = '8/4P3/8/8/8/k7/8/K7 w - - 0 1';
// Both castles legal for White.
const BOTH_CASTLES = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';

describe('sanToSpeech', () => {
  it.each([
    ['e4', 'e 4'],
    ['Nf3', 'knight f 3'],
    ['Nxe5', 'knight takes e 5'],
    ['exd5', 'e takes d 5'],
    ['Nbd2', 'knight b d 2'],
    ['R1e2', 'rook 1 e 2'],
    ['Qh5+', 'queen h 5, check'],
    ['Qxf7#', 'queen takes f 7, checkmate'],
    ['e8=Q+', 'e 8 promotes to queen, check'],
    ['O-O', 'castles kingside'],
    ['O-O-O', 'castles queenside'],
  ])('%s → %s', (san, spoken) => {
    expect(sanToSpeech(san)).toBe(spoken);
  });

  it('returns null for non-SAN', () => {
    expect(sanToSpeech('hello')).toBeNull();
    expect(sanToSpeech('Be')).toBeNull();
  });
});

describe('textToSpeech', () => {
  it('reads moves, move numbers and evals inside coach text', () => {
    expect(textToSpeech('After 12...Nf6 White plays Bxf7+, winning (+1.5).')).toBe(
      'After move 12, knight f 6 White plays bishop takes f 7, check, winning (plus 1.5).',
    );
  });
  it('reads eval arrows', () => {
    expect(textToSpeech('Nc3 lost about 0.4 pawns (+0.4 → +0.0).')).toBe('knight c 3 lost about 0.4 pawns (plus 0.4 to plus 0.0).');
  });
  it('leaves ordinary words and sentence ends alone', () => {
    expect(textToSpeech('Be careful: control e5. Black is fine.')).toBe('Be careful: control e 5. Black is fine.');
    expect(textToSpeech('It costs 2. Black can castle.')).toBe('It costs 2. Black can castle.');
  });
});

describe('spoken verdicts', () => {
  const a = (over: Partial<MoveAnalysis>): MoveAnalysis =>
    ({ san: 'Qh5', bestSan: 'Nf3', verdict: 'mistake', cpLoss: 180, ...over }) as MoveAnalysis;
  it('keeps good moves short and explains errors with the engine move', () => {
    expect(verdictSpeech(a({ verdict: 'best', cpLoss: 0 }))).toBe('Best move.');
    expect(verdictSpeech(a({}))).toBe('Mistake. About 1.8 pawns lost. Better was knight f 3.');
    expect(verdictSpeech(a({ san: 'Qxf7#' }))).toBe('Checkmate. Well played!');
    expect(engineMoveSpeech('Nxe5')).toBe('Engine plays knight takes e 5.');
  });
});

describe('parseSpoken', () => {
  const move = (t: string, fen = START) => {
    const r = parseSpoken(t, fen);
    return r.kind === 'move' ? r.san : r;
  };

  it('understands plain and recogniser-style moves', () => {
    expect(move('e4')).toBe('e4');
    expect(move('E4')).toBe('e4');
    expect(move('e 4')).toBe('e4');
    expect(move('pawn to e four')).toBe('e4');
    expect(move('knight f3')).toBe('Nf3');
    expect(move('night to f three')).toBe('Nf3');
    expect(move('Nf3')).toBe('Nf3');
    expect(move('knight c 3')).toBe('Nc3');
  });

  it('handles captures and castling', () => {
    expect(move('knight takes e5', ITALIAN)).toBe('Nxe5');
    expect(move('Nxe5', ITALIAN)).toBe('Nxe5');
    expect(move('castle', ITALIAN)).toBe('O-O');
    expect(move('castles kingside', ITALIAN)).toBe('O-O');
    expect(move('castle king side', BOTH_CASTLES)).toBe('O-O');
    expect(move('long castle', BOTH_CASTLES)).toBe('O-O-O');
    expect(parseSpoken('castle', BOTH_CASTLES)).toEqual({ kind: 'ambiguous', options: ['O-O', 'O-O-O'] });
  });

  it('asks when two pieces fit, and accepts a disambiguating file', () => {
    expect(parseSpoken('knight d2', TWO_KNIGHTS)).toEqual({ kind: 'ambiguous', options: ['Nbd2', 'Nfd2'] });
    expect(move('knight b d2', TWO_KNIGHTS)).toBe('Nbd2');
    expect(move('knight from f3 to d2', TWO_KNIGHTS)).toBe('Nfd2');
  });

  it('promotes to a queen unless told otherwise', () => {
    expect(move('e8', PROMO)).toBe('e8=Q');
    expect(move('e8 knight', PROMO)).toBe('e8=N');
    expect(move('e 8 promotes to rook', PROMO)).toBe('e8=R');
  });

  it('never returns an illegal move', () => {
    expect(parseSpoken('knight e4', START)).toEqual({ kind: 'none' });
    expect(parseSpoken('e5', START)).toEqual({ kind: 'none' });
    expect(parseSpoken('queen takes f7', START)).toEqual({ kind: 'none' });
  });

  it('recognises coach commands', () => {
    expect(parseSpoken('give me a hint', START)).toEqual({ kind: 'command', command: 'hint' });
    expect(parseSpoken('why', START)).toEqual({ kind: 'command', command: 'why' });
    expect(parseSpoken('take back', START)).toEqual({ kind: 'command', command: 'undo' });
    expect(parseSpoken('flip the board', START)).toEqual({ kind: 'command', command: 'flip' });
    expect(parseSpoken('say that again', START)).toEqual({ kind: 'command', command: 'repeat' });
    expect(parseSpoken('hello there', START)).toEqual({ kind: 'none' });
  });

  it('tries recognition alternatives in order', () => {
    expect(parseAlternatives(['night of three', 'knight f3'], START)).toEqual({
      result: { kind: 'move', san: 'Nf3', from: 'g1', to: 'f3', promotion: undefined },
      heard: 'knight f3',
    });
  });
});
