/** The way into "Second chance" from a game's review: its turning-point card. */
import { useEffect, useState } from 'react';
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
