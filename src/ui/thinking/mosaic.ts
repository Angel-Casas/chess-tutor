/** Drawing for the coach's tiles: chess-piece shapes cut into cells, and cells shown as lettered tiles. */
import { SHAPES } from '../theme';
import type { Cell, Shade, Tile } from './flock';

export type Tone = 'dark' | 'light';

/** Dark wood on the light page, pale wood on the dark one. */
export const COLORS: Record<Tone, Record<Shade, string>> = {
  light: { light: '#7a4a35', mid: '#5b3524', dark: '#3a2117', mark: '#d3a855' },
  dark: { light: '#fbf3e2', mid: '#e8d3ab', dark: '#a8714f', mark: '#a2452c' },
};
/** The shade a ripple leaves on the tiles it passes: lighter wood by day, darker by night. */
const RIPPLE: Record<Tone, string> = { light: '#bd9277', dark: '#a97c5a' };
const FULL = 'KQRBN#';
const FAINT = "·:'.";

export type PieceType = 'P' | 'N' | 'R' | 'Q' | 'K';
/** The shapes the coach takes. No bishop: its outline doesn't read well as a figure on its own. */
export const ORDER: readonly PieceType[] = ['P', 'N', 'R', 'Q', 'K'];

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const surface = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c.getContext('2d', { willReadFrequently: true })!;
};

/** One of the app's piece silhouettes as cells, lit from the left, `h` tiles tall and standing on row `floor`. */
export function pieceCells(type: PieceType, h: number, centre: number, floor: number): Cell[] {
  const s = h / 88;
  const left = Math.round(centre - h / 2);
  const top = Math.round(floor) - h;
  const paint = (draw: (g: CanvasRenderingContext2D) => void) => {
    const g = surface(h, h);
    g.setTransform(s, 0, 0, s, h / 2 - 50 * s, -6 * s);
    draw(g);
    return g.getImageData(0, 0, h, h).data;
  };
  const [body, detail] = SHAPES[type]!;
  const solid = paint((g) => {
    const p = new Path2D(body);
    g.fill(p);
    if (type === 'P') {
      // Closes the thin gap under the pawn's head, which would otherwise split it in two.
      g.lineWidth = 6;
      g.stroke(p);
    }
  });
  const line = paint((g) => {
    g.lineWidth = 4;
    if (detail) g.stroke(new Path2D(detail));
  });
  const cells: Cell[] = [];
  for (let y = 0; y < h; y++) {
    const xs = Array.from({ length: h }, (_, x) => x).filter((x) => solid[(y * h + x) * 4 + 3]! > 120);
    const first = xs[0] ?? 0;
    const span = (xs[xs.length - 1] ?? 0) - first + 1;
    for (const x of xs) {
      const across = (x - first + 0.5) / span;
      const shade: Shade = line[(y * h + x) * 4 + 3]! > 130 ? 'mark' : across < 0.55 ? 'light' : across < 0.8 ? 'mid' : 'dark';
      cells.push({ x: left + x, y: top + y, shade });
    }
  }
  return cells;
}

/** How far the figure has swelled, from 0 to 1, around the middle of its foot. */
export interface Breath {
  depth: number;
  x: number;
  y: number;
}
const WIDER = 0.035;
const TALLER = 0.045;

/** Where a breathing figure shows a point, in tile units. */
export const breathed = (b: Breath, x: number, y: number): [number, number] => [b.x + (x - b.x) * (1 + WIDER * b.depth), b.y + (y - b.y) * (1 + TALLER * b.depth)];

/** A ring of changed shade that spreads over the figure, in tile units. */
export interface Ripple {
  x: number;
  y: number;
  radius: number;
  /** From 0 to 1. */
  strength: number;
}
/** Half the width of the ring, in tiles. */
const RING = 3.2;

export interface Frame {
  tiles: Tile[];
  time: number;
  tone: Tone;
  /** Tile size and panel size, in CSS pixels. */
  size: number;
  width: number;
  height: number;
  /** Tiles on their way back are see-through, because the answer is already there to read. */
  faint: boolean;
  breath: Breath;
  ripple: Ripple | null;
  /** The resting coach blinks now and then. */
  blink: boolean;
}

export function drawTiles(g: CanvasRenderingContext2D, f: Frame) {
  const { size, width, height, time } = f;
  const colors = COLORS[f.tone];
  const [pale, ink] = ['#fff0d7', '#3c1c10'];
  g.clearRect(0, 0, width, height);
  const [ox, oy] = breathed(f.breath, 0, 0);
  g.transform(1 + WIDER * f.breath.depth, 0, 0, 1 + TALLER * f.breath.depth, ox * size, oy * size);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${size * 0.72}px Inter, sans-serif`;
  const cols = Math.ceil(width / size);

  // Several tiles can share a cell: one at rest wins over one flying past.
  const cells = new Map<number, { x: number; y: number; tile: Tile }>();
  for (const tile of f.tiles) {
    if (tile.away) continue;
    const x = Math.round(tile.x);
    const y = Math.round(tile.y);
    if (x < 0 || y < 0 || x >= cols || y * size >= height) continue;
    const key = y * cols + x;
    const there = cells.get(key);
    if (there && (!there.tile.flight || tile.flight)) continue;
    cells.set(key, { x, y, tile });
  }

  const letter = (set: string, h: number) => set[Math.floor(h * 97 + time * (0.5 + h)) % set.length]!;
  for (const { x, y, tile } of cells.values()) {
    const h = hash(x, y);
    const shade = f.blink && tile.home.shade === 'mark' ? 'mid' : tile.home.shade;
    const X = x * size;
    const Y = y * size;
    g.globalAlpha = tile.flight ? (f.faint ? 0.4 : 0.82) : 1;
    g.fillStyle = colors[shade];
    g.fillRect(X + 0.5, Y + 0.5, size - 1, size - 1);
    if (f.ripple && !tile.flight) {
      const off = (Math.hypot(x + 0.5 - f.ripple.x, y + 0.5 - f.ripple.y) - f.ripple.radius) / RING;
      const lift = f.ripple.strength * Math.exp(-off * off);
      if (lift > 0.02) {
        g.globalAlpha = lift;
        g.fillStyle = RIPPLE[f.tone];
        g.fillRect(X + 0.5, Y + 0.5, size - 1, size - 1);
      }
    }
    g.globalAlpha = tile.flight && f.faint ? 0.25 : 0.6;
    const onPale = f.tone === 'dark' ? shade === 'light' || shade === 'mid' : shade === 'mark';
    g.fillStyle = onPale ? ink : pale;
    g.fillText(letter(FULL, h), X + size / 2, Y + size / 2 + 0.4);
    // A little dust around the edges.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      const nh = hash(nx, ny);
      if (nh < 0.7 || cells.has(ny * cols + nx)) continue;
      g.globalAlpha = 0.22;
      g.fillStyle = f.tone === 'dark' ? pale : ink;
      g.fillText(letter(FAINT, nh), nx * size + size / 2, ny * size + size / 2);
    }
  }
  g.globalAlpha = 1;
}
