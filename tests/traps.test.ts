import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { firstPly, TRAPS } from '../src/traps/traps';

describe('traps', () => {
  it.each(TRAPS.map((t) => [t.id, t] as const))('%s is legal, and the right side makes the mistake', (_id, t) => {
    const c = new Chess();
    for (const m of t.moves) expect(c.move(m).san).toBe(m);
    const trapper = t.side === 'w' ? 0 : 1;
    expect(t.mistake % 2).not.toBe(trapper);
    expect(firstPly(t) % 2).toBe(trapper);
    expect(t.moves.length).toBeGreaterThan(t.mistake + 1);
    if (/mate/i.test(t.payoff)) expect(c.isCheckmate()).toBe(true);
  });
  it('ids are unique', () => expect(new Set(TRAPS.map((t) => t.id)).size).toBe(TRAPS.length));
});
