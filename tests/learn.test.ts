import { describe, expect, it } from 'vitest';
import { continuations, describeSan, isSidePly, mainOpenings, openingSide, searchOpenings } from '../src/repertoire/learn';
import { OPENINGS } from '../src/game/openings';

const byName = (n: string) => OPENINGS.find((o) => o.name === n)!;

describe('learn an opening', () => {
  it('learns defences as Black and systems as White', () => {
    expect(openingSide(byName('Sicilian Defense'))).toBe('b');
    expect(openingSide(byName("Queen's Gambit Declined"))).toBe('b');
    expect(openingSide(byName('Italian Game'))).toBe('w');
    expect(openingSide(byName('English Opening'))).toBe('w');
  });

  it('lists each main opening once, without variations', () => {
    const names = mainOpenings().map((o) => o.name);
    expect(names).toContain('Ruy Lopez');
    expect(names.some((n) => n.includes(':'))).toBe(false);
    expect(new Set(names).size).toBe(names.length);
    expect(mainOpenings('b').every((o) => openingSide(o) === 'b')).toBe(true);
  });

  it('offers only direct continuations', () => {
    const italian = byName('Italian Game');
    const next = continuations(italian);
    expect(next.length).toBeGreaterThan(0);
    for (const o of next) {
      expect(o.moves.slice(0, italian.moves.length)).toEqual(italian.moves);
      expect(next.some((x) => x !== o && x.moves.length < o.moves.length && x.moves.every((m, i) => m === o.moves[i]))).toBe(false);
    }
  });

  it('searches by name and ECO code', () => {
    expect(searchOpenings('najdorf')[0]!.name).toContain('Najdorf');
    expect(searchOpenings('b20').some((o) => o.name === 'Sicilian Defense')).toBe(true);
    expect(searchOpenings('  ')).toEqual([]);
  });

  it('describes moves in words', () => {
    expect(describeSan('Nf3')).toBe('Knight to f3');
    expect(describeSan('exd4')).toBe('Pawn takes on d4');
    expect(describeSan('O-O')).toBe('Castle kingside');
    expect(describeSan('Bb5+')).toBe('Bishop to b5, check');
    expect(describeSan('e8=Q')).toBe('Pawn to e8, promotes to queen');
  });

  it('knows whose move each ply is', () => {
    expect(isSidePly('w', 0)).toBe(true);
    expect(isSidePly('b', 0)).toBe(false);
    expect(isSidePly('b', 3)).toBe(true);
  });
});
