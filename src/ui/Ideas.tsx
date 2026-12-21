/**
 * "Ideas": the engine's top moves drawn as arrows on any board, when the player turns them on.
 * One setting (showIdeas) drives every board, so the choice follows the player between tabs.
 */
import { useEffect, useRef, useState } from 'react';
import { topMoves, type Suggestion } from '../repertoire/check';
import { tryMove } from '../game/chessUtil';
import { useSettings } from '../settings';
import { ARROW } from './theme';
import { Icon } from './icons';

export type Arrow = { startSquare: string; endSquare: string; color: string };

/** Engine's top 3 for `fen` while ideas are on; null while thinking. Pass fen = null to pause. */
export function useIdeas(fen: string | null, enabled: boolean): Suggestion[] | null {
  const [res, setRes] = useState<{ fen: string; list: Suggestion[] } | null>(null);
  const token = useRef(0);
  useEffect(() => {
    if (!enabled || !fen) return;
    const my = ++token.current;
    const t = window.setTimeout(() => {
      void topMoves(fen, 3)
        .then((list) => {
          if (token.current === my) setRes({ fen, list });
        })
        .catch(() => undefined);
    }, 120);
    return () => window.clearTimeout(t);
  }, [fen, enabled]);
  if (!enabled || !fen) return null;
  return res && res.fen === fen ? res.list : null;
}

/** Arrows for a list of suggestions, strongest first. */
export function ideaArrows(fen: string | null, list: { san: string }[] | null | undefined): Arrow[] {
  if (!fen || !list) return [];
  const out: Arrow[] = [];
  list.slice(0, 3).forEach((s, i) => {
    const m = tryMove(fen, s.san);
    if (m) out.push({ startSquare: m.from, endSquare: m.to, color: ARROW.ideas[i]! });
  });
  return out;
}

/** The on/off switch shown beside each board. */
export function IdeasToggle({ note }: { note?: string }) {
  const { settings, update } = useSettings();
  const on = settings.showIdeas;
  return (
    <button
      className={`ideas-toggle${on ? ' on' : ''}`}
      aria-pressed={on}
      title={note ?? "Show the engine's top moves as arrows on the board"}
      onClick={() => void update({ showIdeas: !on })}
    >
      <Icon name="ideas" size={18} /> Ideas {on ? 'on' : 'off'}
    </button>
  );
}

/** One line under the board naming the arrows: "Engine ideas: Nf3 +0.4 · d4 +0.3 · c4 +0.2". */
export function IdeasLine({ list, perspective = 1 }: { list: Suggestion[] | null; perspective?: 1 | -1 }) {
  const { settings } = useSettings();
  if (!settings.showIdeas) return null;
  return (
    <p className="ideas-line small">
      <span className="ideas-key" aria-hidden />
      {list === null ? (
        <span className="muted">Engine is looking for ideas…</span>
      ) : list.length === 0 ? (
        <span className="muted">No moves here.</span>
      ) : (
        <>
          <span className="muted">Engine ideas:</span>{' '}
          {list.map((s, i) => (
            <span key={s.san} className="idea" style={{ opacity: 1 - i * 0.2 }}>
              <strong>{s.san}</strong> {((perspective * s.cp) / 100 >= 0 ? '+' : '') + ((perspective * s.cp) / 100).toFixed(1)}
              {i < list.length - 1 ? ' · ' : ''}
            </span>
          ))}
        </>
      )}
    </p>
  );
}
