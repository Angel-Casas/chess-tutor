import { describe, expect, it } from 'vitest';
import { frameSpots, raySpots, tileSize } from '../src/ui/thinking/marks';

const box = { x: 10, y: 20, square: 45, white: true };
const inside = (spots: readonly (readonly [number, number])[], x: number, y: number) =>
  spots.every(([a, b]) => a >= x - 0.01 && b >= y - 0.01 && a + tileSize(box) <= x + 45.01 && b + tileSize(box) <= y + 45.01);

describe("the coach's tiles on the board", () => {
  it('frame exactly the named square, also on a flipped board', () => {
    const e5 = frameSpots(box, 'e5');
    expect(inside(e5, 10 + 4 * 45, 20 + 3 * 45)).toBe(true);
    expect(new Set(e5.map(String)).size).toBe(e5.length);
    expect(inside(frameSpots({ ...box, white: false }, 'e5'), 10 + 3 * 45, 20 + 4 * 45)).toBe(true);
  });
  it('draw arrows between two squares without covering a framed target', () => {
    const spots = raySpots(box, { from: 'g5', to: 'g2' }, true);
    expect(spots.length).toBeGreaterThan(16);
    for (const [, y] of spots) {
      expect(y).toBeGreaterThanOrEqual(20 + 4 * 45 - 0.01);
      expect(y + tileSize(box)).toBeLessThanOrEqual(20 + 6 * 45 + 0.01);
    }
  });
  it('still draw an arrowhead between neighbours, and turn the corner for knights', () => {
    expect(raySpots(box, { from: 'e2', to: 'e3' }, true).length).toBeGreaterThanOrEqual(16);
    const knight = raySpots(box, { from: 'g1', to: 'f3' }, false);
    expect(Math.max(...knight.map((s) => s[0])) - Math.min(...knight.map((s) => s[0]))).toBeGreaterThan(20);
  });
});
