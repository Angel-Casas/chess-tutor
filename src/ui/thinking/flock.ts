/**
 * The motion behind the "thinking" tiles: loose tiles fly like a flock of birds, then settle into
 * a chess piece, hold it, and take off for the next one. Pure maths, no drawing, in tile units.
 */

export type Shade = 'light' | 'mid' | 'dark' | 'mark';

/** One tile of a finished piece. x is measured from the middle of the panel. */
export interface Cell {
  x: number;
  y: number;
  shade: Shade;
}

export interface Tile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Its place in the flock (angle and distance from the middle) and how eager it is. */
  angle: number;
  reach: number;
  pull: number;
  to: Cell;
}

export interface Area {
  width: number;
  top: number;
  bottom: number;
}

/** Seconds spent flying, and for one whole piece (flying, gathering and holding). */
export const FLY = 1.9;
export const CYCLE = 5.4;
/** The first piece starts most of the way through its flight, so short waits still show one. */
const FIRST = 1.2;

export class Flock {
  tiles: Tile[] = [];
  private t = FIRST;
  private piece = 0;
  private side = 1;
  private loose = 0;

  constructor(
    private pieces: Cell[][],
    private area: Area,
    private random: () => number = Math.random,
  ) {
    const filled = pieces.filter((p) => p.length > 0);
    this.pieces = filled;
    if (!filled.length) return;
    const r = random;
    const n = Math.max(...filled.map((p) => p.length));
    this.piece = Math.floor(r() * filled.length);
    this.tiles = Array.from({ length: n }, () => ({
      x: r() * area.width,
      y: area.top + r() * (area.bottom - area.top),
      vx: 0,
      vy: 0,
      angle: r() * Math.PI * 2,
      reach: Math.sqrt(r()),
      pull: 0.75 + r() * 0.5,
      to: filled[0]![0]!,
    }));
    this.assign();
  }

  /** Give every tile a place in the current piece. Spare tiles double up, so no place stays empty. */
  private assign() {
    const cells = this.pieces[this.piece]!;
    const order = cells.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    this.tiles.forEach((tile, i) => (tile.to = cells[order[i % order.length]!]!));
    this.side = this.random() < 0.5 ? 1 : -1;
  }

  /** A tap: everything near it is blown away, then gathers again. */
  scatter(x: number, y: number) {
    this.loose = 0.45;
    for (const q of this.tiles) {
      const dx = q.x - x;
      const dy = q.y - y;
      const d = Math.hypot(dx, dy) + 1;
      const push = 330 / (d * 0.2 + 1) / d;
      q.vx += dx * push;
      q.vy += dy * push;
    }
  }

  step(dt: number) {
    if (!this.tiles.length) return;
    this.t += dt;
    this.loose = Math.max(0, this.loose - dt);
    if (this.t > CYCLE) {
      this.t = 0;
      this.piece = (this.piece + 1) % this.pieces.length;
      this.assign();
    }
    const { t, side } = this;
    const { width, top, bottom } = this.area;
    const flying = t < FLY;
    const spread = Math.min(width * 0.27, 26);
    const cx = width / 2 + Math.sin(t * 2.4) * width * 0.27 * side;
    const cy = (top + bottom) / 2 + Math.sin(t * 4.1) * (bottom - top) * 0.2;
    const cos = Math.cos(t * 0.77 * side);
    const sin = Math.sin(t * 0.77 * side);
    for (const q of this.tiles) {
      let tx = width / 2 + q.to.x;
      let ty = q.to.y;
      let k = (this.loose ? 4 : 62) * q.pull;
      let drag = this.loose ? 2.5 : 12;
      if (flying) {
        const turn = q.angle + t * 1.6;
        const u = Math.cos(turn) * q.reach * spread * (1 + 0.35 * Math.sin(q.angle * 2 + t * 5));
        const v = Math.sin(turn) * q.reach * spread * 0.36 + Math.sin(u * 0.22 + t * 5) * 2.4;
        tx = cx + u * cos - v * sin;
        ty = cy + u * sin + v * cos;
        k = 26 * q.pull;
        drag = 6;
      }
      q.vx += ((tx - q.x) * k - q.vx * drag) * dt;
      q.vy += ((ty - q.y) * k - q.vy * drag) * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
    }
  }

  /** Put every tile straight into its place, for people who prefer no motion. */
  settle() {
    for (const q of this.tiles) {
      q.x = this.area.width / 2 + q.to.x;
      q.y = q.to.y;
      q.vx = q.vy = 0;
    }
  }
}
