import { useCallback, useEffect, useMemo, useState } from 'react';
import { db, type AnalysisRecord, type GameRecord } from '../db/db';
import { buildWeaknessProfile } from '../coach/weakness';
import { TAG_LABEL, type WeaknessTag } from '../coach/types';
import { moveNo, turningPoint } from '../replay/replay';
import { ReviewScreen } from './ReviewScreen';
import { GrowthScreen } from './GrowthScreen';
import { ImportCard } from './ImportCard';
import { BackBar, ScreenHead } from './ScreenHead';
import { MiniBoard } from './MiniBoard';
import { ARROW } from './theme';
import { Icon } from './icons';

const SHOWN = 5;
const TREND = 10;

export type ProgressView = { kind: 'home' } | { kind: 'game'; id: string } | { kind: 'growth' };

interface Data {
  games: GameRecord[];
  analyses: Map<string, AnalysisRecord>;
}

export function ProgressScreen({
  view,
  onView,
  onDrill,
  onPlay,
  onSettings,
}: {
  view: ProgressView;
  onView: (v: ProgressView) => void;
  onDrill: (tag: WeaknessTag | null) => void;
  onPlay: () => void;
  onSettings: () => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [all, setAll] = useState(false);
  const [importing, setImporting] = useState(false);
  const reload = useCallback(() => {
    void Promise.all([db.games.orderBy('createdAt').reverse().toArray(), db.analyses.toArray()]).then(([games, list]) =>
      setData({ games, analyses: new Map(list.map((a) => [a.gameId, a])) }),
    );
  }, []);
  useEffect(() => {
    if (view.kind === 'home') reload();
    window.scrollTo({ top: 0 });
  }, [view, reload]);

  // Oldest first, only games the engine has checked.
  const checked = useMemo(() => (data ? [...data.games].reverse().flatMap((g) => (data.analyses.has(g.id) ? [{ game: g, a: data.analyses.get(g.id)! }] : [])) : []), [data]);
  const weak = useMemo(() => buildWeaknessProfile(checked.map((c) => c.a)), [checked]);

  if (view.kind === 'game') return <ReviewScreen gameId={view.id} onBack={() => onView({ kind: 'home' })} />;
  if (view.kind === 'growth')
    return (
      <>
        <BackBar label="Progress" onBack={() => onView({ kind: 'home' })} />
        <GrowthScreen onDrill={onDrill} />
      </>
    );
  if (!data) return <div className="screen">Loading…</div>;

  const latest = checked[checked.length - 1];
  const tp = latest ? turningPoint(latest.a.moves) : null;
  const trend = checked.slice(-TREND).map((c) => c.a.accuracy);
  const max = Math.max(1, ...weak.top.map((w) => w.count));
  const games = all ? data.games : data.games.slice(0, SHOWN);

  return (
    <div className="screen">
      <ScreenHead title="Progress" onSettings={onSettings} />

      {data.games.length === 0 && (
        <div className="empty">
          <h3>Nothing to look back on yet</h3>
          <p className="muted">Finish a game and it shows up here with the moments that decided it. You can also bring in games from Lichess or Chess.com below.</p>
          <button className="primary" onClick={onPlay}>
            Play a game
          </button>
        </div>
      )}

      {latest && (
        <section>
          {tp ? (
            <div className="headline">
              <MiniBoard
                id="progress-last"
                fen={tp.fenBefore}
                side={latest.game.playerColor}
                arrows={[{ startSquare: tp.uci.slice(0, 2), endSquare: tp.uci.slice(2, 4), color: ARROW.played }]}
              />
              <div>
                <h3>
                  {moveNo(tp.ply)} {tp.san} turned it
                </h3>
                <p className="muted small">The costliest move of your last game, against {latest.game.engineLevel}.</p>
              </div>
            </div>
          ) : (
            <div>
              <h3>A clean last game</h3>
              <p className="muted">No serious mistakes against {latest.game.engineLevel}.</p>
            </div>
          )}
          <button className="primary wide" onClick={() => onView({ kind: 'game', id: latest.game.id })}>
            Review your last game
          </button>
        </section>
      )}

      {trend.length >= 2 && (
        <section>
          <h3>{trendTitle(trend)}</h3>
          <Trend values={trend} />
        </section>
      )}

      {weak.top.length > 0 && (
        <section>
          <h3>What costs you games</h3>
          <ul className="costs">
            {weak.top.map((w) => (
              <li key={w.tag}>
                <div>
                  <strong>{TAG_LABEL[w.tag]}</strong>
                  <span className="muted small">
                    {w.count} {w.count === 1 ? 'time' : 'times'}
                  </span>
                  <div className="bar">
                    <span style={{ width: `${(w.count / max) * 100}%` }} />
                  </div>
                </div>
                <button onClick={() => onDrill(w.tag)}>Practise</button>
              </li>
            ))}
          </ul>
          <button className="wide" onClick={() => onView({ kind: 'growth' })}>
            See all your growth
          </button>
        </section>
      )}

      {data.games.length > 0 && (
        <section>
          <h3>Games</h3>
          <ul className="pick-list">
            {games.map((g) => (
              <li key={g.id}>
                <button onClick={() => onView({ kind: 'game', id: g.id })}>
                  <span className="grow">
                    <strong>{g.engineLevel}</strong>
                    <span className="muted">
                      {outcome(g)} in {Math.ceil(g.sanMoves.length / 2)} moves, {new Date(g.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </span>
                  </span>
                  <span className="rating">{data.analyses.has(g.id) ? `${data.analyses.get(g.id)!.accuracy}%` : ''}</span>
                  <Icon name="next" />
                </button>
              </li>
            ))}
          </ul>
          {data.games.length > SHOWN && (
            <button className="wide" onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `Show all ${data.games.length} games`}
            </button>
          )}
        </section>
      )}

      {importing ? (
        <ImportCard onChange={reload} />
      ) : (
        <button className="wide" onClick={() => setImporting(true)}>
          Bring in games from Lichess or Chess.com
        </button>
      )}
    </div>
  );
}

function outcome(g: GameRecord): string {
  if (g.result === '1/2-1/2') return 'Drawn';
  return (g.result === '1-0') === (g.playerColor === 'w') ? 'Won' : 'Lost';
}

/** Compares the two halves of the shown games; small differences are called steady. */
export function trendTitle(values: number[]): string {
  const half = Math.floor(values.length / 2);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const d = avg(values.slice(-half)) - avg(values.slice(0, half));
  if (values.length < 4 || Math.abs(d) < 3) return values.length < 4 ? 'Your accuracy so far' : 'Your accuracy is steady';
  return d > 0 ? 'Your accuracy is climbing' : 'Your accuracy has dipped';
}

function Trend({ values }: { values: number[] }) {
  const lo = Math.min(...values) - 4;
  const hi = Math.max(...values) + 4;
  const x = (i: number) => 6 + (i / (values.length - 1)) * 328;
  const y = (v: number) => 66 - ((v - lo) / (hi - lo)) * 46;
  const end = values[values.length - 1]!;
  return (
    <svg className="trend" viewBox="0 0 340 92" role="img" aria-label={`Accuracy over your last ${values.length} games: ${values.join(', ')} percent`}>
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(end)} r="5" fill="var(--accent)" />
      <text x="334" y={Math.max(12, y(end) - 10)} textAnchor="end" className="trend-now">
        {end}%
      </text>
      <text x="6" y="88">
        {values[0]}%, {values.length - 1 === 1 ? 'the game before' : `${values.length - 1} games earlier`}
      </text>
    </svg>
  );
}
