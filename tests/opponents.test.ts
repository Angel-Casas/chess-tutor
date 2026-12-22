import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { chooseMove, OPPONENTS, opponentById, pickMove, ratingText, styleBonus } from '../src/opponents/opponents';
import { SKILLS } from '../src/coach/lesson';
import { skillPatch } from '../src/settings';
import type { AnalysisResult } from '../src/engine/uci';

const START = new Chess().fen();
const cp = (uci: string, value: number, i: number) => ({ depth: 6, multipv: i + 1, score: { cp: value }, pv: [uci] });
const fake = (lines: AnalysisResult['lines']) => ({
  analyze: async () => ({ lines, bestmove: lines[0]?.pv[0] ?? null }),
  playMove: async () => 'e2e4',
});
const move = (fen: string, san: string) => new Chess(fen).move(san);

describe('opponents', () => {
  it('get stronger down the list and loosen up toward the bottom', () => {
    for (let i = 1; i < OPPONENTS.length; i++) {
      expect(OPPONENTS[i]!.rating).toBeGreaterThan(OPPONENTS[i - 1]!.rating);
      expect(OPPONENTS[i]!.temp).toBeLessThan(OPPONENTS[i - 1]!.temp);
    }
    expect(ratingText(opponentById('engine'))).toBe('3000+');
  });

  it('every level suggests an opponent that exists', () => {
    for (const s of SKILLS) expect(OPPONENTS.some((o) => o.id === skillPatch(s.id).opponentId)).toBe(true);
  });

  it('pickMove takes the best move at temperature 0 and prefers better moves otherwise', () => {
    const list = [
      { uci: 'a', score: 0 },
      { uci: 'b', score: 100 },
    ];
    expect(pickMove(list, 0)).toBe('b');
    expect(pickMove([], 50)).toBeNull();
    let b = 0;
    for (let i = 0; i < 1000; i++) if (pickMove(list, 100, () => i / 1000) === 'b') b++;
    expect(b).toBeGreaterThan(700);
    expect(b).toBeLessThan(760);
  });

  it('style bonuses match what each opponent is said to do', () => {
    const afterE4D5 = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2';
    expect(styleBonus('pawns', move(afterE4D5, 'exd5'), 2)).toBeGreaterThan(0);
    expect(styleBonus('pawns', move(afterE4D5, 'e5'), 2)).toBe(0);
    expect(styleBonus('queen', move(afterE4D5, 'Qh5'), 2)).toBeGreaterThan(0);
    expect(styleBonus('attack', move(afterE4D5, 'Bb5+'), 2)).toBeGreaterThan(styleBonus('attack', move(afterE4D5, 'a3'), 2));
    expect(styleBonus('quiet', move(afterE4D5, 'Bb5+'), 2)).toBe(0);
  });

  it('chooses only among the engine’s candidates, and plays a mate in one from Otto upward', async () => {
    const pip = { ...opponentById('pip'), book: 0 };
    const lines = [cp('e2e4', 30, 0), cp('d2d4', 20, 1)];
    for (const r of [0, 0.5, 0.999]) expect(['e2e4', 'd2d4']).toContain(await chooseMove(fake(lines), START, [], pip, () => r));
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const mate = [{ depth: 6, multipv: 1, score: { mate: 1 }, pv: ['a1a8'] }, cp('h2h3', 1400, 1)];
    expect(await chooseMove(fake(mate), fen, ['x'], { ...opponentById('otto'), book: 0 }, () => 0.9999)).toBe('a1a8');
  });
});
