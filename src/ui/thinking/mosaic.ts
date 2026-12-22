/** Drawing for the "thinking" tiles: chess-piece shapes cut into cells, and cells shown as lettered tiles. */
import { SHAPES } from '../theme';
import type { Area, Cell, Shade, Tile } from './flock';

export type Tone = 'dark' | 'light';

const COLORS: Record<Tone, Record<Shade | 'glint', string>> = {
  dark: { light: '#fbf3e2', mid: '#e8d3ab', dark: '#a8714f', mark: '#a2452c', glint: '#d3a855' },
  light: { light: '#c99a63', mid: '#b98553', dark: '#7d4a33', mark: '#7a2f1c', glint: '#b98a35' },
};
const FULL = 'KQRBN#';
const PART = 'x+=ab';
const FAINT = "·:'.";

const ORDER = ['P', 'N', 'B', 'R', 'Q', 'K'];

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

/** The app's own piece silhouettes as cells, lit from the left, sized to stand inside the area. */
export function pieceCells(area: Area): Cell[][] {
  const h = Math.round(Math.min(48, Math.max(9, area.bottom - area.top)));
  const s = h / 88;
  const paint = (draw: (g: CanvasRenderingContext2D) => void) => {
    const g = surface(h, h);
    g.setTransform(s, 0, 0, s, h / 2 - 50 * s, -6 * s);
    draw(g);
    return g.getImageData(0, 0, h, h).data;
  };
  return ORDER.map((type) => {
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
        cells.push({ x: x - h / 2, y: Math.round(area.top) + y, shade });
      }
    }
    return cells;
  });
}

export interface Frame {
  tiles: Tile[];
  time: number;
  tone: Tone;
  /** Tile size and panel size, in CSS pixels. */
  size: number;
  width: number;
  height: number;
  /** Tiles above this row are dimmed, so the words there stay readable. */
  top: number;
  /** 0 = all there, 1 = dissolved. */
  gone: number;
}

export function drawTiles(g: CanvasRenderingContext2D, f: Frame) {
  const { size, width, height, time, gone } = f;
  const colors = COLORS[f.tone];
  const ink = f.tone === 'dark' ? '255,240,215' : '70,35,20';
  g.clearRect(0, 0, width, height);
  g.fillStyle = `rgba(${ink},${0.045 * (1 - gone)})`;
  for (let x = size; x < width; x += size) g.fillRect(x, 0, 1, height);
  for (let y = size; y < height; y += size) g.fillRect(0, y, width, 1);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${size * 0.72}px Inter, sans-serif`;
  const cols = Math.ceil(width / size);
  const sweep = (time * 22) % (cols * 2.2);

  // Several tiles can share a cell: keep the most solid one.
  const cells = new Map<number, { x: number; y: number; alpha: number; tile: Tile; glint: boolean }>();
  for (const tile of f.tiles) {
    const x = Math.round(tile.x);
    const y = Math.round(tile.y);
    if (x < 0 || y < 0 || x >= cols || y * size >= height) continue;
    const speed = Math.hypot(tile.vx, tile.vy);
    const alpha = speed > 5 ? Math.min(1, Math.max(0.42, 1 - (speed - 5) / 45)) : 1;
    const key = y * cols + x;
    if ((cells.get(key)?.alpha ?? 0) >= alpha) continue;
    cells.set(key, { x, y, alpha, tile, glint: speed < 5 && Math.abs(tile.x + tile.y * 0.5 - sweep) < 2.2 });
  }

  const letter = (set: string, h: number) => set[Math.floor(h * 97 + time * (0.5 + h)) % set.length]!;
  for (const c of cells.values()) {
    const h = hash(c.x, c.y);
    if (h < gone * 1.05) continue;
    const dim = c.y < f.top ? 0.15 : 1;
    const solid = c.alpha > 0.5;
    const X = c.x * size;
    const Y = c.y * size;
    g.globalAlpha = (solid ? 0.35 + 0.65 * c.alpha : c.alpha * 0.7) * dim;
    g.fillStyle = c.glint ? colors.glint : colors[c.tile.to.shade];
    g.fillRect(X + 0.5, Y + 0.5, size - 1, size - 1);
    const pale = c.glint || c.tile.to.shade === 'light' || c.tile.to.shade === 'mid';
    g.globalAlpha = 0.62 * c.alpha * dim;
    g.fillStyle = pale ? '#3c1c10' : '#fff0d7';
    g.fillText(letter(solid ? FULL : PART, h), X + size / 2, Y + size / 2 + 0.4);
    // A little dust around the edges.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const nh = hash(nx, ny);
      if (nh < 0.62 || nh < gone * 1.05 || cells.has(ny * cols + nx)) continue;
      g.globalAlpha = 0.2 * dim;
      g.fillStyle = `rgb(${ink})`;
      g.fillText(letter(FAINT, nh), nx * size + size / 2, ny * size + size / 2);
    }
  }
  g.globalAlpha = 1;
}
