import { useMemo } from 'react';
import type { Ring } from '../../growth/metrics';

/**
 * A cross-section of a tree trunk: one ring per week, the first week at the heart.
 * Ring width = how much you played that week, ring colour = your accuracy (dark walnut → pale boxwood).
 */

const SIZE = 320;
const R_MAX = 146;
const PITH = 5;

export function ringColor(accuracy: number | null): string {
  if (accuracy === null) return 'oklch(0.9 0.02 80)';
  const t = Math.max(0, Math.min(1, (accuracy - 50) / 45));
  return `oklch(${(0.5 + 0.38 * t).toFixed(3)} ${(0.075 + 0.01 * t).toFixed(3)} ${(48 + 34 * t).toFixed(1)})`;
}

// Fixed "grain": the same wobble for every ring keeps them concentric, like real wood.
const WAVES: [number, number, number][] = [
  [3, 0.032, 0.7],
  [5, 0.018, 2.1],
  [8, 0.01, 4.4],
  [13, 0.005, 1.3],
];

function ringPath(r: number, jitter: number): string {
  const pts: string[] = [];
  const steps = 96;
  const amp = Math.min(1, r / 40);
  for (let i = 0; i < steps; i++) {
    const th = (i / steps) * Math.PI * 2;
    let w = 0;
    for (const [k, a, p] of WAVES) w += a * Math.sin(k * th + p + jitter * 0.05);
    const rr = r * (1 + w * amp);
    pts.push(`${(rr * Math.cos(th)).toFixed(2)} ${(rr * Math.sin(th)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

export function GrowthRings({ rings, selected, onSelect }: { rings: Ring[]; selected: number; onSelect: (i: number) => void }) {
  const radii = useMemo(() => {
    const maxMoves = Math.max(1, ...rings.map((r) => r.moves));
    const widths = rings.map((r) => (r.games === 0 ? 1.2 : 3 + 9 * Math.sqrt(r.moves / maxMoves)));
    const total = widths.reduce((a, b) => a + b, 0);
    const scale = Math.min(2.4, (R_MAX - PITH) / Math.max(1, total));
    let acc = PITH;
    return widths.map((w) => (acc += w * scale));
  }, [rings]);

  const outer = radii[radii.length - 1] ?? PITH;
  return (
    <svg
      className="rings"
      viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`}
      role="img"
      aria-label={`Growth rings: ${rings.length} week${rings.length === 1 ? '' : 's'} of play, newest on the outside`}
    >
      {/* bark */}
      <path d={ringPath(outer + 7, 0)} fill="var(--walnut)" />
      <path d={ringPath(outer + 3, 0)} fill="oklch(0.42 0.05 50)" />
      {/* rings, outermost first so each inner disc paints over the one around it */}
      {rings
        .map((r, i) => ({ r, i }))
        .reverse()
        .map(({ r, i }) => (
          <path
            key={r.weekStart}
            className={`ring-disc${i === selected ? ' selected' : ''}`}
            style={{ animationDelay: `${Math.min(1200, i * 45)}ms` }}
            d={ringPath(radii[i]!, i)}
            fill={ringColor(r.accuracy)}
            stroke="oklch(0.38 0.05 45 / 0.55)"
            strokeWidth={r.games === 0 ? 0.6 : 0.9}
            onClick={() => onSelect(i)}
          />
        ))}
      {/* medullary rays */}
      {[0.4, 1.7, 2.9, 4.2, 5.3].map((a) => (
        <line key={a} x1={0} y1={0} x2={Math.cos(a) * outer * 0.92} y2={Math.sin(a) * outer * 0.92} stroke="oklch(0.35 0.04 45 / 0.12)" strokeWidth={0.8} pointerEvents="none" />
      ))}
      <circle r={PITH * 0.7} fill="oklch(0.4 0.06 45)" pointerEvents="none" />
      {selected >= 0 && radii[selected] !== undefined && (
        <path className="ring-mark" d={ringPath(radii[selected]!, selected)} fill="none" stroke="var(--accent)" strokeWidth={2.2} pointerEvents="none" />
      )}
    </svg>
  );
}
