/** Ways into "Second chance" from Review: the hub over your games list and the turning-point card of one game. */
import { useEffect, useState } from 'react';
import { db } from '../db/db';
import type { MoveAnalysis } from '../coach/types';
import { VERDICT_LABEL } from '../coach/classify';
import { formatEval } from '../engine/uci';
import { moveNo, playerCp, turningPoint } from '../replay/replay';
import { replayResults, replayId, type ReplayResult } from '../replay/store';
import './replay.css';

export const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

/** Best replay result per `${gameId}:${ply}`, reloaded when `key` changes. */
export function useReplayResults(gameId?: string, key?: unknown): Map<string, ReplayResult> {
  const [map, setMap] = useState(new Map<string, ReplayResult>());
  useEffect(() => {
    void replayResults(gameId)
      .then((list) => setMap(new Map(list.map((r) => [r.id, r]))))
      .catch(() => undefined);
  }, [gameId, key]);
  return map;
}

/** Top of one game's review: the moment the game turned, with a button to replay it. */
export function TurningPointCard({ gameId, moves, color, onReplay }: { gameId: string; moves: MoveAnalysis[]; color: 'w' | 'b'; onReplay: (m: MoveAnalysis) => void }) {
  const results = useReplayResults(gameId);
  const tp = turningPoint(moves);
  if (!tp) return null;
  const done = results.get(replayId(gameId, tp.ply));
  return (
    <div className="card turning">
      <h3>The turning point</h3>
      <p>
        <span className={`badge v-${tp.verdict}`}>{VERDICT_LABEL[tp.verdict]}</span> {moveNo(tp.ply)} {tp.san} took you from{' '}
        {formatEval(playerCp(tp.evalBeforeWhite, color))} to {formatEval(playerCp(tp.evalAfterWhite, color))}. Go back and play it again against the
        engine until you find a better path.
      </p>
      <div className="row">
        <button className="primary" onClick={() => onReplay(tp)}>
          {done ? 'Replay it again' : 'Replay this moment'}
        </button>
        {done && <span className="replay-badge">Rewritten {starText(done.stars)}</span>}
      </div>
    </div>
  );
}

interface Pending {
  gameId: string;
  label: string;
  move: MoveAnalysis;
}

/** Over the games list: turning points from your analysed games you haven't rewritten yet. */
export function ReplayHub({ onOpen }: { onOpen: (gameId: string, ply: number) => void }) {
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [rewritten, setRewritten] = useState(0);
  useEffect(() => {
    void (async () => {
      const [analyses, games, results] = await Promise.all([db.analyses.toArray(), db.games.toArray(), replayResults().catch(() => [])]);
      const done = new Set(results.map((r) => r.id));
      const byId = new Map(games.map((g) => [g.id, g]));
      const list: Pending[] = [];
      for (const a of analyses) {
        const g = byId.get(a.gameId);
        const tp = g ? turningPoint(a.moves) : null;
        if (!g || !tp || done.has(replayId(g.id, tp.ply))) continue;
        list.push({ gameId: g.id, move: tp, label: `${new Date(g.createdAt).toLocaleDateString()} vs ${g.engineLevel}` });
      }
      list.sort((x, y) => (byId.get(y.gameId)?.createdAt ?? 0) - (byId.get(x.gameId)?.createdAt ?? 0));
      setPending(list);
      setRewritten(results.length);
    })();
  }, []);
  if (!pending || (pending.length === 0 && rewritten === 0)) return null;
  const first = pending[0];
  return (
    <div className="card turning">
      <h3>Second chances</h3>
      {first ? (
        <>
          <p>
            {pending.length === 1 ? 'One game has' : `${pending.length} games have`} a moment where it slipped away. Latest: {moveNo(first.move.ply)}{' '}
            {first.move.san} <span className="muted">({first.label})</span>.
          </p>
          <div className="row">
            <button className="primary" onClick={() => onOpen(first.gameId, first.move.ply)}>
              Replay it
            </button>
            {rewritten > 0 && <span className="replay-badge">{rewritten} rewritten so far</span>}
          </div>
        </>
      ) : (
        <p className="muted">
          {rewritten === 1 ? 'Your turning point is' : `All ${rewritten} turning points are`} rewritten. Your next game will bring a new one.
        </p>
      )}
    </div>
  );
}
