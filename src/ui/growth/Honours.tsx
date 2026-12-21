import type { Milestone } from '../../growth/metrics';

const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** A club honours board: names in gold leaf on walnut, earned by skill only. */
export function HonoursBoard({ items }: { items: Milestone[] }) {
  const earned = items.filter((m) => m.earnedAt !== null).sort((a, b) => (b.earnedAt ?? 0) - (a.earnedAt ?? 0));
  const next = items
    .filter((m) => m.earnedAt === null)
    .sort((a, b) => (b.progress ? b.progress[0] / b.progress[1] : 0) - (a.progress ? a.progress[0] / a.progress[1] : 0));
  return (
    <div className="honours">
      <div className="honours-head">
        <span className="honours-rule" />
        <span>Honours</span>
        <span className="honours-rule" />
      </div>
      {earned.length === 0 && <p className="honours-empty">Your first honour is one reviewed game away.</p>}
      <ol className="honours-list">
        {earned.map((m) => (
          <li key={m.id} className="earned">
            <span className="h-title">{m.title}</span>
            <span className="h-dots" />
            <span className="h-date">{m.earnedAt ? fmt(m.earnedAt) : 'earned'}</span>
            <span className="h-detail">{m.detail}</span>
          </li>
        ))}
        {next.map((m) => (
          <li key={m.id} className="locked">
            <span className="h-title">{m.title}</span>
            <span className="h-dots" />
            <span className="h-date">{m.progress ? `${Math.min(m.progress[0], m.progress[1])} / ${m.progress[1]}` : 'to come'}</span>
            <span className="h-detail">{m.detail}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
