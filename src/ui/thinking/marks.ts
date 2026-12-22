/** Where the coach's tiles land on the board: a frame round a square, and an arrow for a move or an attack. Pure maths. */

export interface BoardBox {
  /** Top left corner of the a8 square (h1 when flipped), and the size of one square. */
  x: number;
  y: number;
  square: number;
  white: boolean;
}

export type Spot = readonly [x: number, y: number];

/** Tiles along one side of a square. */
const SIDE = 9;

const corner = (b: BoardBox, sq: string): Spot => {
  const f = sq.charCodeAt(0) - 97;
  const r = Number(sq[1]) - 1;
  return [b.x + (b.white ? f : 7 - f) * b.square, b.y + (b.white ? 7 - r : r) * b.square];
};
const centre = (b: BoardBox, sq: string): Spot => {
  const [x, y] = corner(b, sq);
  return [x + b.square / 2, y + b.square / 2];
};

export const tileSize = (b: BoardBox) => b.square / SIDE;

export function frameSpots(b: BoardBox, sq: string): Spot[] {
  const z = tileSize(b);
  const [x, y] = corner(b, sq);
  const out: Spot[] = [];
  const e = SIDE - 1;
  // Clockwise from the top left, so the frame closes as the tiles arrive.
  for (let i = 0; i < e; i++) out.push([x + i * z, y]);
  for (let i = 0; i < e; i++) out.push([x + e * z, y + i * z]);
  for (let i = 0; i < e; i++) out.push([x + (e - i) * z, y + e * z]);
  for (let i = 0; i < e; i++) out.push([x, y + (e - i) * z]);
  return out;
}

/** `framed`: the arrow stops at the edge of its target, because a frame goes round it. */
export function raySpots(b: BoardBox, ray: { from: string; to: string }, framed: boolean): Spot[] {
  const z = tileSize(b);
  const from = centre(b, ray.from);
  const to = centre(b, ray.to);
  const dx = Math.abs(to[0] - from[0]);
  const dy = Math.abs(to[1] - from[1]);
  const files = Math.round(dx / b.square);
  const ranks = Math.round(dy / b.square);
  const knight = files * ranks === 2;
  // Knights go round the corner, long leg first.
  const points: Spot[] = knight ? [from, ranks > files ? [from[0], to[1]] : [to[0], from[1]], to] : [from, to];
  const out: Spot[] = [];
  for (let j = 1; j < points.length; j++) {
    const [ax, ay] = points[j - 1]!;
    const [bx, by] = points[j]!;
    const length = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const put = (along: number, across: number) => out.push([ax + ux * along - uy * across * z - z / 2, ay + uy * along + ux * across * z - z / 2]);
    // Diagonals leave and enter a square through its corner, which is further from the centre.
    const edge = (b.square / 2) * (dx > 1 && dy > 1 && !knight ? Math.SQRT2 : 1);
    const last = j === points.length - 1;
    const rows = 4;
    const stop = last ? length - (framed ? edge : b.square * 0.1) - rows * z : length;
    for (let v = j === 1 ? edge + z / 2 : 0; v <= stop; v += z) put(v, 0);
    if (!last) continue;
    if (Math.abs(Math.abs(ux) - Math.abs(uy)) < 0.01) {
      // Diagonal: a solid corner of tiles keeps to the grid, where a turned triangle would leave holes.
      const tip = length - (framed ? edge : b.square * 0.1) - z * 0.7;
      const [tx, ty] = [ax + ux * tip - z / 2, ay + uy * tip - z / 2];
      for (let i = 0; i < rows; i++) for (let k = 0; i + k < rows; k++) out.push([tx - Math.sign(ux) * i * z, ty - Math.sign(uy) * k * z]);
    } else for (let r = rows - 1; r >= 0; r--) for (let o = -r; o <= r; o++) put(stop + (rows - r - 0.5) * z, o);
  }
  return out;
}
