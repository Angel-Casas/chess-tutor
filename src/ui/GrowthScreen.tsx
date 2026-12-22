import { useEffect, useMemo, useState } from 'react';
import { db } from '../db/db';
import { buildWeaknessProfile } from '../coach/weakness';
import { TAG_ADVICE, TAG_LABEL, type WeaknessTag } from '../coach/types';
import { buildGrowth, NO_EXTRAS, type GrowthExtras, type GrowthGame } from '../growth/metrics';
import { letterInput } from '../growth/letter';
import { SAMPLE_EXTRAS, sampleGames } from '../growth/sample';
import { GrowthRings, ringColor } from './growth/GrowthRings';
import { ShapeChart, Sparkline } from './growth/ShapeChart';
import { WeaknessMap } from './growth/WeaknessMap';
import { HonoursBoard } from './growth/Honours';
import { CoachNote } from './growth/CoachNote';
import './growth/growth.css';

const fmtWeek = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

async function loadGames(): Promise<{ games: GrowthGame[]; extras: GrowthExtras }> {
  const [games, analyses, puzzles, lines] = await Promise.all([db.games.toArray(), db.analyses.toArray(), db.puzzles.toArray(), db.repertoire.toArray()]);
  const byId = new Map(games.map((g) => [g.id, g]));
  const out: GrowthGame[] = [];
  for (const a of analyses) {
    const g = byId.get(a.gameId);
    if (!g || a.moves.length === 0) continue;
    out.push({ id: a.gameId, at: g.createdAt || a.createdAt, accuracy: a.accuracy, playerColor: g.playerColor, moves: a.moves });
  }
  return {
    games: out,
    extras: {
      puzzleReps: puzzles.reduce((s, p) => s + p.reps + p.lapses, 0),
      puzzlesMastered: puzzles.filter((p) => p.interval >= 21).length,
      linesLearned: lines.filter((l) => l.reps >= 2).length,
    },
  };
}

/**
 * Your growth: progress shown as real skill gains from your own games, never logins.
 * Growth rings per week, what has changed since you started, streaks that mean something,
 * a board map of where you go wrong, an honours board, and a weekly note from your coach.
 */
export function GrowthScreen({ onDrill }: { onDrill: (tag: WeaknessTag | null) => void }) {
  const [data, setData] = useState<{ games: GrowthGame[]; extras: GrowthExtras } | null>(null);
  const [sample, setSample] = useState(false);
  const [ring, setRing] = useState(-1);
  const now = useMemo(() => Date.now(), []);

  useEffect(() => {
    void loadGames().then(setData);
  }, []);

  const games = useMemo(() => (sample ? sampleGames(now) : (data?.games ?? [])), [sample, data, now]);
  const extras = sample ? SAMPLE_EXTRAS : (data?.extras ?? NO_EXTRAS);
  const report = useMemo(() => buildGrowth(games, extras, now), [games, extras, now]);
  const weak = useMemo(() => buildWeaknessProfile([...games].sort((a, b) => a.at - b.at)), [games]);
  const input = useMemo(() => letterInput(report, now), [report, now]);
  useEffect(() => setRing(report.rings.length - 1), [report.rings.length]);

  if (!data) return <div className="screen">Loading…</div>;

  if (games.length === 0) {
    return (
      <div className="screen growth">
        <h2>Your growth</h2>
        <div className="growth-empty">
          <div className="rings-wrap ghost" aria-hidden="true">
            <GrowthRings rings={buildGrowth(sampleGames(now), NO_EXTRAS, now).rings} selected={-1} onSelect={() => {}} />
          </div>
          <p>
            Every week you play adds a ring to your tree. Its width shows how much you played, its colour how accurately. Under it you will see what has
            really changed in your chess, where on the board you go wrong, and the honours you have earned.
          </p>
          <p className="muted small">Play a game in Play, or bring in your games under Progress. Once the engine has checked them, your growth appears here.</p>
          <button className="primary" onClick={() => setSample(true)}>
            See an example
          </button>
        </div>
      </div>
    );
  }

  const drill = sample ? null : (t: WeaknessTag) => onDrill(t);
  const sel = report.rings[ring];
  const acc = report.gains.find((g) => g.id === 'accuracy')!;
  const others = report.gains.filter((g) => g.id !== 'accuracy');
  const thisWeekStart = report.rings[report.rings.length - 1]?.weekStart ?? now;

  return (
    <div className="screen growth">
      {sample && (
        <div className="sample-bar">
          <span>Example with made-up games</span>
          <button onClick={() => setSample(false)}>Back to mine</button>
        </div>
      )}
      <h2>Your growth</h2>
      <p className="growth-headline">
        {report.headline ? report.headline.sentence : acc.now !== null ? acc.sentence : `${report.stats.length} game${report.stats.length === 1 ? '' : 's'} on record. Each one adds to your rings.`}
      </p>

      {/* 1 · rings */}
      <section className="g-section g-split">
        <div className="rings-wrap">
          <GrowthRings rings={report.rings} selected={ring} onSelect={setRing} />
        </div>
        <div>
          <h3>Growth rings</h3>
          <p className="muted small">
            One ring for every week since your first game, newest on the outside. Wider rings mean more games, paler wood means higher accuracy.
          </p>
          <div className="ring-legend" aria-hidden="true">
            <span>less accurate</span>
            <span className="ring-scale" style={{ background: `linear-gradient(90deg, ${ringColor(50)}, ${ringColor(72)}, ${ringColor(95)})` }} />
            <span>more</span>
          </div>
          {sel && (
            <div className="ring-week">
              <div className="row space">
                <button aria-label="Earlier week" onClick={() => setRing(Math.max(0, ring - 1))} disabled={ring <= 0}>
                  ‹
                </button>
                <div className="ring-week-title">
                  <strong>Week of {fmtWeek(sel.weekStart)}</strong>
                  <span className="muted small">
                    ring {ring + 1} of {report.rings.length}
                  </span>
                </div>
                <button aria-label="Later week" onClick={() => setRing(Math.min(report.rings.length - 1, ring + 1))} disabled={ring >= report.rings.length - 1}>
                  ›
                </button>
              </div>
              {sel.games === 0 ? (
                <p className="muted">A quiet week: no games. The ring stays thin, like a dry summer.</p>
              ) : (
                <div className="stats">
                  <div>
                    <div className="big">{sel.games}</div>
                    <div className="muted small">game{sel.games === 1 ? '' : 's'}</div>
                  </div>
                  <div>
                    <div className="big">{sel.accuracy}%</div>
                    <div className="muted small">accuracy</div>
                  </div>
                  <div>
                    <div className="big">{sel.cleanGames}</div>
                    <div className="muted small">without a mistake</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2 · real skill gains */}
      <section className="g-section">
        <h3>What has really changed</h3>
        <p className="muted small">
          {report.stats.length >= 4
            ? `Your first ${Math.min(10, Math.floor(report.stats.length / 2))} games against your latest ${Math.min(10, Math.floor(report.stats.length / 2))}, measured by the engine.`
            : 'After four reviewed games, this compares where you started with where you are now.'}
        </p>
        <div className="g-split">
          <figure className="shape-wrap">
            <ShapeChart gains={report.gains} />
            <figcaption className="shape-key">
              <span className="k-then" /> when you started <span className="k-now" /> now
            </figcaption>
          </figure>
          <ul className="gains">
            {[acc, ...others].map((g) => (
              <li key={g.id}>
                <div className="gain-head">
                  <strong>{g.label}</strong>
                  {g.gain !== null && Math.abs(g.gain) >= 0.05 && (
                    <span className={g.gain > 0 ? 'gain-up' : 'gain-down'}>
                      {g.gain > 0 ? '▲' : '▼'} {Math.round(Math.abs(g.gain) * 100)}%
                    </span>
                  )}
                  <Sparkline values={g.series} lowerIsBetter={g.id !== 'accuracy'} />
                </div>
                <p className="small">{g.sentence}</p>
                {g.tag && g.gain !== null && g.gain <= -0.1 && drill && (
                  <button className="chip" onClick={() => drill(g.tag!)}>
                    Drill {TAG_LABEL[g.tag].toLowerCase()}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 3 · growth streaks */}
      <section className="g-section">
        <h3>Streaks that mean something</h3>
        <div className="streaks">
          <div className="streak">
            <div className="streak-n">{report.clean.current}</div>
            <div>
              <strong>game{report.clean.current === 1 ? '' : 's'} in a row without a blunder</strong>
              <p className="muted small">Your best run: {report.clean.best}. One blunder resets it.</p>
              <div className="tally" aria-hidden="true">
                {Array.from({ length: Math.min(20, Math.max(report.clean.best, 5)) }, (_, i) => (
                  <span key={i} className={i < report.clean.current ? 'on' : i < report.clean.best ? 'best' : ''} />
                ))}
              </div>
            </div>
          </div>
          <div className="streak">
            <div className="streak-n">{report.rising.current}</div>
            <div>
              <strong>week{report.rising.current === 1 ? '' : 's'} in a row above your own average</strong>
              <p className="muted small">
                Each week you play counts when your accuracy beats your average from all the games before it. Quiet weeks do not break it. Best: {report.rising.best}.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4 · weakness map */}
      <section className="g-section">
        <h3>Your weakness map</h3>
        <WeaknessMap games={games} onDrill={drill} />
        {weak.top.length > 0 && (
          <>
            <h4>Your top {weak.top.length === 1 ? 'weakness' : `${weak.top.length} to work on`}</h4>
            <ol className="weak-top">
              {weak.top.map((s) => (
                <li key={s.tag}>
                  <div className="row space">
                    <strong>{TAG_LABEL[s.tag]}</strong>
                    <span className="muted small">
                      {s.count}× in {s.games} game{s.games === 1 ? '' : 's'} · −{(s.totalCpLoss / 100).toFixed(1)} pawns
                    </span>
                  </div>
                  <p className="small">{TAG_ADVICE[s.tag]}</p>
                  {drill && (
                    <button className="chip" onClick={() => drill(s.tag)}>
                      Drill these positions
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      {/* 5 · honours + 6 · coach's note */}
      <section className="g-section g-split top">
        <div>
          <h3>Honours board</h3>
          <HonoursBoard items={report.milestones} />
        </div>
        <div>
          <h3>A note from your coach</h3>
          <CoachNote input={input} weekStart={thisWeekStart} sample={sample} />
        </div>
      </section>
    </div>
  );
}
