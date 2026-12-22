import { describe, expect, it } from 'vitest';
import { Flock, HOLD, THINK, WANDER, WANDER_HOLD, type Cell } from '../src/ui/thinking/flock';

const bounds = { width: 60, height: 44 };
const block = (x0: number, y0: number, w: number, h: number): Cell[] =>
  Array.from({ length: w * h }, (_, i) => ({ x: x0 + (i % w), y: y0 + Math.floor(i / w), shade: 'light' as const }));
const small = block(4, 30, 6, 10);
const big = block(25, 10, 10, 30);
const seeded = () => {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const run = (f: Flock, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) f.step(1 / 30);
};
/** How many places of a shape have a tile resting on them. */
const filled = (f: Flock, cells: Cell[]) => {
  const on = new Set(f.tiles.filter((t) => !t.flight).map((t) => `${t.x},${t.y}`));
  return cells.filter((c) => on.has(`${c.x},${c.y}`)).length;
};
const change = THINK.spread + THINK.air * 1.15 + 0.1;
const resting = () => {
  const f = new Flock(bounds, seeded());
  f.place(small, big.length);
  return f;
};

describe('coach tiles', () => {
  it('rests as a complete figure and stays still', () => {
    const f = resting();
    run(f, 3);
    expect(f.tiles).toHaveLength(big.length);
    expect(filled(f, small)).toBe(small.length);
    expect(f.moving).toBe(false);
  });

  it('builds a piece steadily, a few tiles at a time, from the bottom up', () => {
    const f = resting();
    f.think([big]);
    const counts: number[] = [];
    for (let t = 0; t < change; t += 0.25) {
      run(f, 0.25);
      counts.push(filled(f, big));
    }
    expect(counts.at(-1)).toBe(big.length);
    // No sudden jump: never more than a sixth of the piece in a quarter of a second.
    const jumps = counts.map((c, i) => c - (counts[i - 1] ?? 0));
    expect(Math.max(...jumps)).toBeLessThan(big.length / 6);

    const half = resting();
    half.think([big]);
    run(half, change * 0.55);
    expect(filled(half, big.slice(-100))).toBeGreaterThan(filled(half, big.slice(0, 100)));
  });

  it('goes on to the next piece after a pause', () => {
    const other = block(20, 20, 20, 15);
    const f = resting();
    f.think([big, other]);
    run(f, change);
    const first = filled(f, big) === big.length ? big : other;
    run(f, HOLD + change);
    expect(filled(f, first === big ? other : big)).toBe(300);
  });

  it('comes back to rest, even from the middle of a flight', () => {
    const f = resting();
    f.think([big]);
    run(f, 1.7);
    f.rest(small);
    run(f, 2.2);
    expect(filled(f, small)).toBe(small.length);
    expect(f.moving).toBe(false);
    run(f, 10);
    expect(filled(f, small)).toBe(small.length);
  });

  it('wanders slowly at rest, but not while tiles are lent to the board', () => {
    const slow = WANDER.spread + WANDER.air * 1.15 + 0.1;
    const f = resting();
    f.wander([small, big]);
    run(f, WANDER_HOLD - 0.5);
    expect(f.moving).toBe(false);
    f.tiles[0]!.away = true;
    run(f, WANDER_HOLD * 2);
    expect(filled(f, small)).toBe(small.length);
    f.tiles[0]!.away = false;
    run(f, WANDER_HOLD + slow);
    expect(filled(f, big)).toBe(big.length);
    expect(f.shape).toBe(big);
    run(f, WANDER_HOLD + slow);
    expect(filled(f, small)).toBe(small.length);
    expect(f.shape).toBe(small);
    f.wander([]);
    run(f, WANDER_HOLD * 2);
    expect(f.moving).toBe(false);
  });

  it('scatters on a tap, stays inside the panel, and gathers again', () => {
    const f = resting();
    f.scatter(7, 35);
    run(f, 0.4);
    expect(filled(f, small)).toBeLessThan(small.length / 4);
    expect(f.tiles.every((t) => t.x >= 0 && t.x < bounds.width && t.y >= 0 && t.y < bounds.height)).toBe(true);
    run(f, 2.4);
    expect(filled(f, small)).toBe(small.length);
  });

  it('scatters without drawing the edges of the panel', () => {
    for (const cells of [block(25, 12, 10, 28), block(4, 20, 10, 20)]) {
      const f = new Flock(bounds, seeded());
      f.place(cells);
      const first = cells[0]!;
      f.scatter(first.x + 5, first.y + 12);
      for (let i = 0; i < 70; i++) {
        f.step(1 / 30);
        expect(f.tiles.every((t) => t.x >= 3 && t.x <= bounds.width - 3 && t.y >= 3 && t.y <= 40)).toBe(true);
        // Never a row or column of tiles pressed against a limit.
        const flying = f.tiles.filter((t) => t.flight);
        expect(flying.filter((t) => t.y < 5).length).toBeLessThan(8);
        expect(flying.filter((t) => t.x > bounds.width - 6).length).toBeLessThan(8);
      }
      expect(filled(f, cells)).toBe(cells.length);
    }
  });

  it('copes with nothing to show', () => {
    const f = new Flock(bounds, seeded());
    f.place([]);
    f.think([[]]);
    f.rest([]);
    run(f, 1);
    expect(f.tiles).toHaveLength(0);
  });
});
