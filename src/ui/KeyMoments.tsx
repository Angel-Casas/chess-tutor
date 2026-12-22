/**
 * The key moments of a reviewed game: a list with one board that always shows the moment being read.
 * A tap or click picks a moment. A mouse can also just point at one; the board goes back when it leaves.
 * The board sits beside the list, or stays above it on narrow screens, so both are in view together.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import type { Color } from 'chess.js';
import { VERDICT_LABEL } from '../coach/classify';
import { TAG_LABEL, type MoveAnalysis } from '../coach/types';
import { formatEval } from '../engine/uci';
import type { CoachResult } from '../ai/coach';
import type { ExplainMoveOutput } from '../ai/prompts';
import { moveNo } from '../replay/replay';
import type { ReplayResult } from '../replay/store';
import { useSettings } from '../settings';
import { BoardArrows } from './BoardArrows';
import { SourceNote } from './CoachPanel';
import { Explanation } from './Explanation';
import { IdeasLine, IdeasToggle, ideaArrows, useIdeas } from './Ideas';
import { starText } from './ReplayEntry';
import { ARROW, BOARD } from './theme';
import { ThinkingCard } from './thinking/CoachFigure';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function KeyMoments({
  moments,
  side,
  picked,
  onPick,
  whys,
  thinking,
  busy,
  onWhy,
  canReplay,
  onReplay,
  resultOf,
}: {
  moments: MoveAnalysis[];
  side: Color;
  /** Ply of the picked moment; the first one is shown until the player picks. */
  picked: number | null;
  onPick: (ply: number) => void;
  /** The coach's explanations so far, by ply. */
  whys: Record<number, CoachResult<ExplainMoveOutput>>;
  /** Ply the coach is explaining right now. */
  thinking: number | null;
  busy: boolean;
  onWhy: (m: MoveAnalysis) => void;
  canReplay: (m: MoveAnalysis) => boolean;
  onReplay: (m: MoveAnalysis) => void;
  resultOf: (m: MoveAnalysis) => ReplayResult | undefined;
}) {
  const { settings } = useSettings();
  const [pointed, setPointed] = useState<number | null>(null);
  const tapped = useRef<{ row: HTMLElement; top: number } | null>(null);
  const open = moments.find((m) => m.ply === picked) ?? moments[0];
  const shown = moments.find((m) => m.ply === pointed) ?? open;
  const ideas = useIdeas(open?.fenBefore ?? null, settings.showIdeas);

  // Opening one moment closes another: keep the tapped row where the finger is, then bring its details into view.
  useLayoutEffect(() => {
    const t = tapped.current;
    tapped.current = null;
    if (!t) return;
    window.scrollBy({ top: t.row.getBoundingClientRect().top - t.top, behavior: 'instant' });
    t.row.scrollIntoView({ block: 'nearest', behavior: calm() ? 'instant' : 'smooth' });
  }, [open?.ply]);

  if (!open || !shown) {
    return (
      <>
        <h3>Key moments</h3>
        <p className="muted">No inaccuracies or worse. Nice game!</p>
      </>
    );
  }

  const orientation = side === 'w' ? 'white' : 'black';
  return (
    <section className="moments">
      <h3>Key moments</h3>
      <div className="moment-board">
        <div className="board-wrap small">
          <Chessboard
            options={{ ...BOARD, id: 'review', position: shown.fenBefore, boardOrientation: orientation, allowDragging: false, showAnimations: false }}
          />
          <BoardArrows
            orientation={orientation}
            arrows={[
              // Engine ideas other than the best move (that one stays green).
              ...(shown === open ? ideaArrows(open.fenBefore, ideas).filter((a) => a.startSquare + a.endSquare !== open.bestUci.slice(0, 4)) : []),
              { startSquare: shown.uci.slice(0, 2), endSquare: shown.uci.slice(2, 4), color: ARROW.played },
              { startSquare: shown.bestUci.slice(0, 2), endSquare: shown.bestUci.slice(2, 4), color: ARROW.best },
            ]}
          />
        </div>
        <p className="moment-key small">
          <span>
            <i style={{ background: ARROW.played }} /> You played {moveNo(shown.ply)} {shown.san}
          </span>
          <span>
            <i style={{ background: ARROW.best }} /> Best was {shown.bestSan}
          </span>
        </p>
      </div>

      <ul className="list">
        {moments.map((m) => {
          const isOpen = m === open;
          const done = resultOf(m);
          const why = whys[m.ply];
          return (
            <li
              key={m.ply}
              className={isOpen ? 'open' : undefined}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setPointed(m.ply)}
              onPointerLeave={() => setPointed(null)}
            >
              <button
                className={`list-item${isOpen ? ' active' : ''}`}
                aria-expanded={isOpen}
                onClick={(e) => {
                  if (isOpen) return;
                  const row = e.currentTarget.parentElement!;
                  tapped.current = { row, top: row.getBoundingClientRect().top };
                  onPick(m.ply);
                }}
              >
                <span>
                  <span className={`badge v-${m.verdict}`}>{VERDICT_LABEL[m.verdict]}</span> {moveNo(m.ply)} {m.san}{' '}
                  <span className="muted">(best {m.bestSan})</span>
                </span>
                <span className="muted">
                  {formatEval(m.evalBeforeWhite)} → {formatEval(m.evalAfterWhite)}
                  {m.tags.length > 0 && ` · ${m.tags.map((t) => TAG_LABEL[t]).join(', ')}`}
                  {done && <span className="replay-badge"> · Rewritten {starText(done.stars)}</span>}
                </span>
              </button>
              {isOpen && (
                <div className="moment-more">
                  <p className="muted small">Best line: {m.bestLineSan.join(' ')}</p>
                  <div className="row">
                    <button onClick={() => onWhy(m)} disabled={busy}>
                      {thinking === m.ply ? 'Thinking…' : 'Why?'}
                    </button>
                    {canReplay(m) && (
                      <button className="primary" onClick={() => onReplay(m)}>
                        Replay from here
                      </button>
                    )}
                    <IdeasToggle />
                  </div>
                  <IdeasLine list={ideas} />
                  <ThinkingCard active={thinking === m.ply} />
                  {why && (
                    <>
                      <Explanation e={why.value} />
                      <SourceNote r={why} />
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
