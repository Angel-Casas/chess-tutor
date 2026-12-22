import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { SKILLS } from '../src/coach/lesson';
import { SET_PUZZLES, setPuzzles } from '../src/drills/set';

describe('bundled puzzles', () => {
  it('are playable positions with a legal line', () => {
    for (const p of SET_PUZZLES) {
      const c = new Chess(p.fen);
      for (const m of p.line) c.move(m);
    }
  });
  it.each(SKILLS.map((s) => s.id))('%s has a set to solve', (id) => {
    const list = setPuzzles(id, 0);
    expect(list.length).toBeGreaterThanOrEqual(15);
    expect(list.every((p) => p.kind === 'set' && p.move.uci === p.move.bestUci)).toBe(true);
  });
});
