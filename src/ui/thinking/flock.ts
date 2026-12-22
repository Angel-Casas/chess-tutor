/**
 * The motion of the coach's tiles. At rest they slowly wander from piece to piece, and while the
 * coach thinks they stream: one tile after another lifts off the top, curves through the air and lands
 * on the next piece, which grows from the bottom up. Pure maths, no drawing, in tile units.
 */

export type Shade = 'light' | 'mid' | 'dark' | 'mark';

/** One tile of a finished shape. */
export interface Cell {
  x: number;
  y: number;
  shade: Shade;
}

interface Flight {
  start: number;
  length: number;
  /** Control points of a cubic curve. */
  path: readonly [number, number, number, number, number, number, number, number];
}

export interface Tile {
  x: number;
  y: number;
  /** Where it rests, or where it is about to land. */
  home: Cell;
  next: { cell: Cell; at: number; side: number } | null;
  flight: Flight | null;
  /** Lent to the board: its place in the figure stays empty until it is back. */
  away?: boolean;
}

export interface Bounds {
  width: number;
  height: number;
}

interface Pace {
  /** Seconds between the first and the last tile lifting off. */
  spread: number;
  /** Seconds one tile spends in the air. */
  air: number;
  /** How wide the curves swing, from 0 to 1. */
  swing: number;
}

export const THINK: Pace = { spread: 3, air: 1.2, swing: 1 };
export const RETURN: Pace = { spread: 0.8, air: 0.8, swing: 0.35 };
/** At rest: slow and close to the figure, so it doesn't pull the eye off the board. */
export const WANDER: Pace = { spread: 7, air: 1.8, swing: 0.2 };
/** Seconds a finished piece stands still before the next change, while thinking and at rest. */
export const HOLD = 1.2;
export const WANDER_HOLD = 14;

/** A tap: the furthest a tile is blown, and the empty margin it leaves along the edges, in tiles. */
const BURST = 24;
const EDGE = 3;

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class Flock {
  tiles: Tile[] = [];
  private time = 0;
  private settled = 0;
  private pieces: Cell[][] = [];
  private piece = 0;
  private round = { pace: THINK, hold: HOLD };
  private wave = 0;

  constructor(
    private bounds: Bounds,
    private random: () => number = Math.random,
  ) {}

  /** True while any tile is in the air or waiting to lift off. */
  get moving(): boolean {
    return this.tiles.some((t) => t.flight || t.next);
  }

  /** Which of the pieces it shows or is turning into. 0 is the resting figure unless it is thinking. */
  get shown(): number {
    return this.piece;
  }

  /** Puts `count` tiles straight onto a shape. */
  place(cells: Cell[], count = cells.length) {
    if (!cells.length) return;
    const n = Math.max(count, cells.length);
    this.pieces = [];
    this.piece = 0;
    this.tiles = Array.from({ length: n }, (_, i) => {
      const home = cells[Math.floor((i * cells.length) / n)]!;
      return { x: home.x, y: home.y, home, next: null, flight: null };
    });
  }

  /** Starts going round these pieces until `rest` is called. */
  think(pieces: Cell[][]) {
    this.pieces = pieces.filter((p) => p.length > 0);
    if (!this.pieces.length) return;
    this.round = { pace: THINK, hold: HOLD };
    this.piece = Math.floor(this.random() * this.pieces.length);
    this.send(this.pieces[this.piece]!, THINK);
  }

  /** Back to one shape, and stay there. */
  rest(cells: Cell[]) {
    this.pieces = [];
    this.piece = 0;
    this.send(cells, RETURN);
  }

  /** From the resting figure, which is the first of these, slowly on to the others and round again. */
  wander(pieces: Cell[][]) {
    this.pieces = pieces.filter((p) => p.length > 0);
    this.piece = 0;
    this.settled = 0;
    this.round = { pace: WANDER, hold: WANDER_HOLD };
  }

  /** Queues every tile for a new shape: the highest leave first, the lowest places fill first. */
  private send(cells: Cell[], pace: Pace) {
    if (!cells.length || !this.tiles.length) return;
    const n = this.tiles.length;
    const jitter = () => this.random() * 2.5;
    const leaving = this.tiles.map((tile) => ({ tile, k: tile.y + jitter() })).sort((a, b) => a.k - b.k);
    const places = cells.map((cell) => ({ cell, k: -cell.y + jitter() })).sort((a, b) => a.k - b.k);
    this.wave = this.random() * Math.PI * 2;
    this.pace = pace;
    leaving.forEach(({ tile }, i) => {
      const at = this.time + (i / n) * pace.spread;
      // Neighbours in the queue take similar curves, so they read as one stream.
      const side = Math.sin(this.wave + (i / n) * Math.PI * 3);
      tile.next = { cell: places[Math.floor((i * places.length) / n)]!.cell, at, side };
    });
  }
  private pace: Pace = THINK;

  private launch(tile: Tile, to: Cell, side: number) {
    const { width, height } = this.bounds;
    const wobble = () => (this.random() - 0.5) * 4;
    const reach = Math.min(width * 0.42, 30) * side * this.pace.swing;
    const top = Math.min(tile.y, to.y);
    const x = (v: number) => clamp(v, 1, width - 2);
    const y = (v: number) => clamp(v, 1, height - 2);
    tile.flight = {
      start: this.time,
      length: this.pace.air * (0.85 + this.random() * 0.3),
      path: [tile.x, tile.y, x(tile.x + reach + wobble()), y(top - 7 + wobble()), x(to.x + reach * 0.8 + wobble()), y(to.y - 9 + wobble()), to.x, to.y],
    };
    tile.home = to;
    tile.next = null;
  }

  /**
   * A tap: everything near it is blown up and outwards, then comes back one by one. The cloud thins
   * out well before the edges of the canvas, so the canvas never shows as a box.
   */
  scatter(x: number, y: number) {
    const { width, height } = this.bounds;
    const near = Math.max(12, Math.min(width, height) * 0.45);
    /** How far a tile can go from `from` along `dir` before it comes close to an edge. */
    const room = (from: number, dir: number, size: number) => (dir === 0 ? Infinity : Math.max(0, (dir > 0 ? size - EDGE - from : from - EDGE) / Math.abs(dir)));
    for (const t of this.tiles) {
      const dx = t.x - x;
      const dy = t.y - y;
      const d = Math.hypot(dx, dy);
      if (d > near) continue;
      const angle = Math.atan2(dy, dx) + (this.random() - 0.5) * 1.2;
      let ux = Math.cos(angle);
      // The coach stands on something, so nothing flies down through it.
      const uy = -Math.abs(Math.sin(angle));
      const wish = BURST * (0.3 + 0.7 * this.random()) * (1.15 - 0.6 * (d / near));
      // Next to the side of the screen it flies to the open side instead.
      if (room(t.x, ux, width) < wish) ux = room(t.x, -ux, width) > room(t.x, ux, width) ? -ux : ux;
      const free = Math.min(room(t.x, ux, width), room(t.y, uy, height));
      // Slows down towards the limit instead of stopping at it, which would draw a straight line.
      const far = free > 0 ? wish / (1 + wish / free) : 0;
      const px = t.x + ux * far;
      const py = t.y + uy * far;
      t.flight = { start: this.time, length: 0.9 + this.random() * 1.3, path: [t.x, t.y, px, py, px, py, t.home.x, t.home.y] };
    }
  }

  step(dt: number) {
    this.time += dt;
    let busy = false;
    for (const t of this.tiles) {
      if (t.next && this.time >= t.next.at) this.launch(t, t.next.cell, t.next.side);
      // It keeps its shape while some of its tiles are pointing at the board.
      if (t.next || t.away) busy = true;
      const f = t.flight;
      if (!f) continue;
      const raw = (this.time - f.start) / f.length;
      if (raw >= 1) {
        t.x = t.home.x;
        t.y = t.home.y;
        t.flight = null;
        continue;
      }
      busy = true;
      const u = smooth(clamp(raw, 0, 1));
      const v = 1 - u;
      const [x0, y0, x1, y1, x2, y2, x3, y3] = f.path;
      const a = v * v * v;
      const b = 3 * v * v * u;
      const c = 3 * v * u * u;
      const d = u * u * u;
      t.x = a * x0 + b * x1 + c * x2 + d * x3;
      t.y = a * y0 + b * y1 + c * y2 + d * y3;
    }
    this.settled = busy ? 0 : this.settled + dt;
    if (this.pieces.length && this.settled >= this.round.hold) {
      this.settled = 0;
      this.piece = (this.piece + 1) % this.pieces.length;
      this.send(this.pieces[this.piece]!, this.round.pace);
    }
  }
}
