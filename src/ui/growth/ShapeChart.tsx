import { SHAPE_SKILLS, type SkillGain } from '../../growth/metrics';

/** "The shape of your game": your first games (dashed) against your latest (gold), one axis per skill. */
export function ShapeChart({ gains }: { gains: SkillGain[] }) {
  const skills = SHAPE_SKILLS.map((id) => gains.find((g) => g.id === id)!).filter(Boolean);
  const n = skills.length;
  const R = 92;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const r = (R * Math.max(4, v)) / 100;
    return [r * Math.cos(a), r * Math.sin(a)] as const;
  };
  const poly = (key: 'thenScore' | 'nowScore') => skills.map((s, i) => pt(i, s[key] ?? 0).join(',')).join(' ');
  const hasThen = skills.some((s) => s.thenScore !== null);
  const hasNow = skills.some((s) => s.nowScore !== null);
  return (
    <svg className="shape" viewBox="-150 -125 300 250" role="img" aria-label="The shape of your game: your first games compared with your latest, per skill">
      {[25, 50, 75, 100].map((v) => (
        <polygon key={v} points={skills.map((_, i) => pt(i, v).join(',')).join(' ')} fill="none" stroke="var(--rule)" strokeWidth={v === 100 ? 1 : 0.7} />
      ))}
      {skills.map((s, i) => {
        const [x, y] = pt(i, 100);
        const [lx, ly] = pt(i, 122);
        return (
          <g key={s.id}>
            <line x1={0} y1={0} x2={x} y2={y} stroke="var(--rule)" strokeWidth={0.7} />
            <text x={lx} y={ly} textAnchor={Math.abs(lx) < 8 ? 'middle' : lx > 0 ? 'start' : 'end'} dominantBaseline="middle" className="shape-label">
              {s.label}
            </text>
          </g>
        );
      })}
      {hasThen && <polygon className="shape-then" points={poly('thenScore')} />}
      {hasNow && <polygon className="shape-now" points={poly('nowScore')} />}
      {hasNow &&
        skills.map((s, i) => {
          if (s.nowScore === null) return null;
          const [x, y] = pt(i, s.nowScore);
          return <circle key={s.id} cx={x} cy={y} r={2.6} fill="var(--accent)" />;
        })}
    </svg>
  );
}

/** Tiny trend line. `lowerIsBetter` flips it so "up" always means improving. */
export function Sparkline({ values, lowerIsBetter }: { values: number[]; lowerIsBetter: boolean }) {
  if (values.length < 3) return <svg className="spark" viewBox="0 0 80 24" aria-hidden="true" />;
  const vs = lowerIsBetter ? values.map((v) => -v) : values;
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const span = hi - lo || 1;
  const pts = vs.map((v, i) => `${((i / (vs.length - 1)) * 78 + 1).toFixed(1)},${(22 - ((v - lo) / span) * 20).toFixed(1)}`);
  return (
    <svg className="spark" viewBox="0 0 80 24" aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke="var(--accent)" strokeWidth={1.3} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1]!.split(',')[0]} cy={pts[pts.length - 1]!.split(',')[1]} r={2} fill="var(--gold)" stroke="var(--accent)" strokeWidth={0.8} />
    </svg>
  );
}
