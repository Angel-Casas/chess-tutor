/**
 * Arrows drawn over a board as one SVG layer, replacing the board library's arrows.
 *
 * Each arrow is painted in a solid colour and made see-through as a whole group, so the shaft and the head
 * never stack two transparent layers where they meet. Arrows draw themselves in; the engine's best move and
 * the book move in "Learn an opening" also carry a small glint that travels along them.
 */
import { useEffect, useState } from 'react';
import { ARROW } from './theme';

export interface BoardArrow {
  startSquare: string;
  endSquare: string;
  color: string;
}

const SQ = 100;
const SHAFT = 15;
const HEAD_W = 42;
const HEAD_L = 34;

function centre(sq: string, white: boolean): [number, number] {
  const f = sq.charCodeAt(0) - 97;
  const r = Number(sq[1]) - 1;
  const x = white ? f : 7 - f;
  const y = white ? 7 - r : r;
  return [x * SQ + SQ / 2, y * SQ + SQ / 2];
}

/** "oklch(… / 0.55)" → ["oklch(…)", 0.55]. Colours without alpha are fully opaque. */
function splitAlpha(color: string): [string, number] {
  const m = /^(.*?)\s*\/\s*([\d.]+)\s*\)$/.exec(color);
  return m ? [`${m[1]})`, Number(m[2])] : [color, 1];
}

/** Points of the arrow's centre line: straight, or an L for knight moves (long leg first). */
function route(a: [number, number], b: [number, number]): [number, number][] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const ax = Math.abs(dx) / SQ;
  const ay = Math.abs(dy) / SQ;
  if ((ax === 1 && ay === 2) || (ax === 2 && ay === 1)) {
    const corner: [number, number] = ay > ax ? [a[0], b[1]] : [b[0], a[1]];
    return [a, corner, b];
  }
  return [a, b];
}

function geometry(raw: [number, number][]) {
  // Start a little off the origin square's centre so the moving piece stays visible.
  const [sx, sy] = raw[0]!;
  const [nx0, ny0] = raw[1]!;
  const sl = Math.hypot(nx0 - sx, ny0 - sy) || 1;
  const points: [number, number][] = [[sx + ((nx0 - sx) / sl) * 18, sy + ((ny0 - sy) / sl) * 18], ...raw.slice(1)];
  const n = points.length;
  const [px, py] = points[n - 2]!;
  const [tx, ty] = points[n - 1]!;
  const len = Math.hypot(tx - px, ty - py) || 1;
  const ux = (tx - px) / len;
  const uy = (ty - py) / len;
  // The tip stops a little short of the square's centre so the piece under it stays readable.
  const tip: [number, number] = [tx - ux * 12, ty - uy * 12];
  const base: [number, number] = [tip[0] - ux * HEAD_L, tip[1] - uy * HEAD_L];
  const shaftPts = [...points.slice(0, -1), [base[0] + ux * 2, base[1] + uy * 2] as [number, number]];
  const shaft = 'M' + shaftPts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L');
  const nx = -uy * (HEAD_W / 2);
  const ny = ux * (HEAD_W / 2);
  const head = `M${tip[0].toFixed(1)} ${tip[1].toFixed(1)} L${(base[0] + nx).toFixed(1)} ${(base[1] + ny).toFixed(1)} L${(base[0] - nx).toFixed(1)} ${(
    base[1] - ny
  ).toFixed(1)}Z`;
  const glide = 'M' + [...points.slice(0, -1), tip].map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L');
  return { shaft, head, glide };
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduced;
}

/**
 * `ring`: a square to mark with a gold ring that opens out once (a move just played correctly).
 * Change `ring.id` to play it again on the same square.
 */
export function BoardArrows({
  arrows,
  orientation,
  ring,
}: {
  arrows: BoardArrow[];
  orientation: 'white' | 'black';
  ring?: { square: string; id: number } | null;
}) {
  const reduced = useReducedMotion();
  if (!arrows.length && !ring) return null;
  const white = orientation === 'white';
  const rc = ring ? centre(ring.square, white) : null;
  return (
    <svg className="board-arrows" viewBox={`0 0 ${8 * SQ} ${8 * SQ}`} aria-hidden>
      {ring && rc && (
        <circle key={`ring${ring.id}`} className={`board-ring${reduced ? ' still' : ''}`} cx={rc[0]} cy={rc[1]} r={40} fill="none" stroke="oklch(0.7 0.12 80)" strokeWidth={6} />
      )}
      {arrows.map((a) => {
        if (a.startSquare === a.endSquare) return null;
        const [solid, alpha] = splitAlpha(a.color);
        const g = geometry(route(centre(a.startSquare, white), centre(a.endSquare, white)));
        const featured = a.color === ARROW.best || a.color === ARROW.book;
        return (
          <g key={`${a.startSquare}${a.endSquare}${a.color}${orientation}`} className={`arrow${featured ? ' featured' : ''}`} style={{ opacity: alpha }}>
            <path className="arrow-shaft" d={g.shaft} pathLength={1} stroke={solid} strokeWidth={SHAFT} fill="none" strokeLinejoin="round" />
            <path className="arrow-head" d={g.head} fill={solid} />
            {featured && !reduced && (
              <circle className="arrow-glint" r={6.5} fill="oklch(0.98 0.02 85)" opacity={0}>
                <animate attributeName="opacity" values="0;0.95;0.95;0;0" keyTimes="0;0.08;0.5;0.6;1" dur="1.6s" begin="0.45s" repeatCount="indefinite" />
                <animateMotion path={g.glide} dur="1.6s" begin="0.45s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;0.6;1" calcMode="linear" />
              </circle>
            )}
          </g>
        );
      })}
    </svg>
  );
}
