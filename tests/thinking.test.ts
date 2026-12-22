import { describe, expect, it } from 'vitest';
import { CYCLE, FLY, Flock, type Cell } from '../src/ui/thinking/flock';

const area = { width: 60, top: 8, bottom: 36 };
const block = (w: number, h: number): Cell[] => Array.from({ length: w * h }, (_, i) => ({ x: (i % w) - w / 2, y: 10 + Math.floor(i / w), shade: 'light' as const }));
const seeded = () => {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const run = (f: Flock, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) f.step(1 / 30);
};
/** How many places of the piece have a tile on them. */
const filled = (f: Flock, cells: Cell[]) => {
  const on = new Set(f.tiles.map((t) => `${Math.round(t.x)},${Math.round(t.y)}`));
  return cells.filter((c) => on.has(`${Math.round(30 + c.x)},${c.y}`)).length;
};

describe('thinking tiles', () => {
  it('has enough tiles for the biggest piece', () => {
    expect(new Flock([block(4, 5), block(10, 20)], area, seeded()).tiles).toHaveLength(200);
  });

  it('fills every place of a piece while it holds', () => {
    const cells = block(10, 20);
    const f = new Flock([cells], area, seeded());
    run(f, 3.4);
    expect(filled(f, cells)).toBe(200);
  });

  it('takes off again and forms the next piece', () => {
    const cells = block(10, 20);
    const f = new Flock([cells], area, seeded());
    run(f, CYCLE - 1.2 + FLY * 0.7);
    expect(filled(f, cells)).toBeLessThan(120);
    run(f, 3);
    expect(filled(f, cells)).toBe(200);
  });

  it('scatters on a tap and gathers again', () => {
    const cells = block(10, 20);
    const f = new Flock([cells], area, seeded());
    run(f, 2.4);
    f.scatter(30, 20);
    run(f, 0.3);
    expect(filled(f, cells)).toBeLessThan(120);
    run(f, 1.4);
    expect(filled(f, cells)).toBe(200);
  });

  it('can settle at once, and copes with nothing to draw', () => {
    const cells = block(4, 4);
    const f = new Flock([cells], area, seeded());
    f.settle();
    expect(filled(f, cells)).toBe(16);
    const none = new Flock([[]], area, seeded());
    none.step(1);
    none.settle();
    expect(none.tiles).toHaveLength(0);
  });
});
