import { useMemo, useState } from 'react';
import { BOARD_COLORS } from '../theme';
import { buildHeatmap, type GrowthGame } from '../../growth/metrics';
import { TAG_LABEL, type WeaknessTag } from '../../coach/types';
import { VERDICT_LABEL } from '../../coach/classify';

const TAGS = Object.keys(TAG_LABEL) as WeaknessTag[];
const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/**
 * Where your mistakes land, on a board seen from your side (your pieces start at the bottom,
 * the kingside is on the right, whichever colour you played).
 */
export function WeaknessMap({ games, onDrill }: { games: GrowthGame[]; onDrill: ((t: WeaknessTag) => void) | null }) {
  const [tag, setTag] = useState<WeaknessTag | null>(null);
  const [sq, setSq] = useState<number | null>(null);
  const map = useMemo(() => buildHeatmap(games, tag), [games, tag]);
  const cell = 40;
  const picked = sq !== null ? map.cells[sq]! : [];

  return (
    <div className="wmap">
      <div className="wmap-chips" role="group" aria-label="Show mistakes of one kind">
        <button className={`chip${tag === null ? ' on' : ''}`} onClick={() => { setTag(null); setSq(null); }} aria-pressed={tag === null}>
          All mistakes
        </button>
        {TAGS.map((t) => (
          <button key={t} className={`chip${tag === t ? ' on' : ''}`} onClick={() => { setTag(t); setSq(null); }} aria-pressed={tag === t}>
            {TAG_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="wmap-body">
        <figure className="wmap-board">
          <span className="wmap-side top">their side</span>
          <svg viewBox={`0 0 ${cell * 8} ${cell * 8}`} role="grid" aria-label={`Board heat map of ${map.total} mistakes`}>
            {Array.from({ length: 64 }, (_, i) => {
              const rank = Math.floor(i / 8);
              const file = i % 8;
              const x = file * cell;
              const y = (7 - rank) * cell;
              const n = map.cells[i]!.length;
              const heat = map.max ? n / map.max : 0;
              return (
                <g
                  key={i}
                  className="wmap-sq"
                  role="gridcell"
                  tabIndex={n ? 0 : -1}
                  aria-label={`${String.fromCharCode(97 + file)}${rank + 1}: ${n} mistake${n === 1 ? '' : 's'}`}
                  onClick={() => setSq(n ? i : null)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && n && setSq(i)}
                >
                  <rect x={x} y={y} width={cell} height={cell} fill={(rank + file) % 2 ? BOARD_COLORS.light : BOARD_COLORS.dark} />
                  {n > 0 && <rect className="heat" x={x} y={y} width={cell} height={cell} fill="oklch(0.42 0.15 25)" opacity={0.18 + 0.67 * heat} style={{ animationDelay: `${(rank + file) * 25}ms` }} />}
                  {n > 0 && (
                    <text x={x + cell / 2} y={y + cell / 2} textAnchor="middle" dominantBaseline="central" className={heat > 0.45 ? 'heat-n light' : 'heat-n'}>
                      {n}
                    </text>
                  )}
                  {sq === i && <rect x={x + 1.5} y={y + 1.5} width={cell - 3} height={cell - 3} fill="none" stroke="var(--gold)" strokeWidth={3} />}
                </g>
              );
            })}
          </svg>
          <span className="wmap-side bottom">your side</span>
          <figcaption className="wmap-axis">
            <span>queenside</span>
            <span>kingside</span>
          </figcaption>
        </figure>
        <div className="wmap-notes">
          {map.total === 0 ? (
            <p className="muted">{tag ? `No ${TAG_LABEL[tag].toLowerCase()} mistakes on record. Good.` : 'No mistakes on record yet.'}</p>
          ) : (
            <p className="muted small">
              {map.total} mistake{map.total === 1 ? '' : 's'}
              {tag ? ` tagged ${TAG_LABEL[tag].toLowerCase()}` : ''}, marked on the square your piece went to. Darker means more often. Tap a square.
            </p>
          )}
          {map.insights.length > 0 && (
            <ul className="wmap-insights">
              {map.insights.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          {picked.length > 0 && (
            <div className="wmap-detail">
              <h4>
                {String.fromCharCode(97 + (sq! % 8))}
                {Math.floor(sq! / 8) + 1} · {picked.length} mistake{picked.length === 1 ? '' : 's'}
              </h4>
              <ul>
                {picked.slice(0, 5).map((m, i) => (
                  <li key={i}>
                    <span className={`mv v-${m.verdict}`}>{m.san}</span> <span className="muted">({VERDICT_LABEL[m.verdict].toLowerCase()}, {fmt(m.at)})</span>, the engine wanted{' '}
                    <strong>{m.bestSan}</strong>
                    {m.tags.length > 0 && <span className="muted"> · {m.tags.map((t) => TAG_LABEL[t]).join(', ')}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {tag && onDrill && map.total > 0 && (
            <button className="primary" onClick={() => onDrill(tag)}>
              Drill {TAG_LABEL[tag].toLowerCase()} positions
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
