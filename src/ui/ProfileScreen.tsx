import { useEffect, useState } from 'react';
import { db } from '../db/db';
import { buildWeaknessProfile, type WeaknessProfile } from '../coach/weakness';
import { TAG_ADVICE, TAG_LABEL, type WeaknessTag } from '../coach/types';

export function ProfileScreen({ onDrill }: { onDrill: (tag: WeaknessTag | null) => void }) {
  const [profile, setProfile] = useState<WeaknessProfile | null>(null);

  useEffect(() => {
    void db.analyses
      .orderBy('createdAt')
      .toArray()
      .then((rows) => setProfile(buildWeaknessProfile(rows)));
  }, []);

  if (!profile) return <div className="screen">Loading…</div>;

  const max = Math.max(1, ...profile.all.map((s) => s.count));
  return (
    <div className="screen">
      <h2>Your weaknesses</h2>
      <p className="muted">
        {profile.gamesAnalyzed} analyzed game(s), {profile.movesAnalyzed} of your moves checked by the engine.
      </p>
      {profile.top.length === 0 && <p>No recurring mistakes yet. Play and review a few games to build your profile.</p>}

      {profile.top.map((s, i) => (
        <div className="card" key={s.tag}>
          <div className="row space">
            <strong>
              #{i + 1} {TAG_LABEL[s.tag]}
            </strong>
            <span className="muted">
              {s.count}× in {s.games} game(s) · −{(s.totalCpLoss / 100).toFixed(1)} pawns
            </span>
          </div>
          <p>{TAG_ADVICE[s.tag]}</p>
          {s.examples[0] && (
            <p className="muted">
              Latest: you played {s.examples[0].san}, the engine wanted {s.examples[0].bestSan}.
            </p>
          )}
          <button onClick={() => onDrill(s.tag)}>Drill these positions</button>
        </div>
      ))}

      {profile.all.length > 0 && (
        <div className="card">
          <h3>All mistake types</h3>
          {profile.all.map((s) => (
            <div className="bar-row" key={s.tag}>
              <span>{TAG_LABEL[s.tag]}</span>
              <span className="bar">
                <span style={{ width: `${(s.count / max) * 100}%` }} />
              </span>
              <span>{s.count}</span>
            </div>
          ))}
          <h3>By game phase</h3>
          {(['opening', 'middlegame', 'endgame'] as const).map((p) => (
            <div className="bar-row" key={p}>
              <span style={{ textTransform: 'capitalize' }}>{p}</span>
              <span className="bar">
                <span style={{ width: `${(profile.byPhase[p] / Math.max(1, ...Object.values(profile.byPhase))) * 100}%` }} />
              </span>
              <span>{profile.byPhase[p]}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
