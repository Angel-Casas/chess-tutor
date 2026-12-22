/**
 * The coach's lesson: the game stops and the board acts out a few short steps.
 * `useLessonBoard` drives the board; `CoachStop` is the panel under it. Nothing here ever scrolls.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { LessonStep } from '../coach/lesson';
import { Icon } from './icons';
import { ARROW, HL } from './theme';
import type { BoardArrow } from './BoardArrows';
import { ThinkingTiles } from './thinking/ThinkingTiles';

const FIRST_MOVE_MS = 700;
const MOVE_MS = 850;

export interface LessonBoard {
  fen: string;
  arrows: BoardArrow[];
  squares: Record<string, CSSProperties>;
}

/** What the board shows for a step: its opening position, then its moves one by one, then arrows and outlines. */
export function useLessonBoard(step: LessonStep | null): LessonBoard | null {
  const [played, setPlayed] = useState<{ step: LessonStep | null; n: number }>({ step: null, n: 0 });
  const n = played.step === step ? played.n : 0;
  const total = step?.play?.length ?? 0;
  useEffect(() => {
    if (!step || n >= total) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setPlayed({ step, n: still ? total : n + 1 }), still ? 0 : n === 0 ? FIRST_MOVE_MS : MOVE_MS);
    return () => window.clearTimeout(t);
  }, [step, n, total]);
  return useMemo(() => {
    if (!step) return null;
    const squares: Record<string, CSSProperties> = {};
    const last = n > 0 ? step.play![n - 1]! : null;
    if (last) {
      squares[last.from] = HL.last;
      squares[last.to] = HL.lastTo;
    }
    const settled = n >= total;
    if (settled) for (const s of step.hot ?? []) squares[s] = { ...squares[s], ...HL.hot };
    return {
      fen: last?.fen ?? step.fen,
      squares,
      arrows: settled
        ? (step.arrows ?? []).map((a) => ({ startSquare: a.from, endSquare: a.to, color: a.kind === 'better' ? ARROW.best : ARROW.played }))
        : [],
    };
  }, [step, n, total]);
}

interface Props {
  steps: LessonStep[];
  index: number;
  onIndex: (i: number) => void;
  /** Ask the AI for more; null once its steps are in. */
  onWhy: (() => void) | null;
  asking: boolean;
  note?: string | null;
  onTakeBack: () => void;
  /** "Play on" after the game was stopped, or "Back to the game" when the player opened the lesson. */
  onLeave: () => void;
  leaveLabel: string;
}

export function CoachStop({ steps, index, onIndex, onWhy, asking, note, onTakeBack, onLeave, leaveLabel }: Props) {
  const step = steps[index]!;
  const end = index === steps.length - 1;
  const actions = useRef<HTMLDivElement>(null);
  return (
    <section className="coach-stop" aria-label="Coach">
      <ThinkingTiles active={asking} tone="dark" top={62} floor={actions} />
      <div className="steps" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
        {steps.map((_, i) => (
          <i key={i} className={i <= index ? 'on' : ''} />
        ))}
      </div>
      <p className={asking ? 'waiting' : undefined} aria-live="polite">
        {asking ? 'The coach is thinking…' : step.text}
      </p>
      <div className="stop-extra">
        {note && <span>{note}</span>}
        {end && onWhy && !asking && <button onClick={onWhy}>Explain it in words</button>}
      </div>
      <div className="stop-actions" ref={actions}>
        <button className="round" aria-label="Previous step" disabled={index === 0 || asking} onClick={() => onIndex(index - 1)}>
          <Icon name="back" />
        </button>
        {end ? (
          <>
            <button className="light" onClick={onTakeBack}>
              <Icon name="undo" /> Take it back
            </button>
            <button onClick={onLeave}>{leaveLabel}</button>
          </>
        ) : (
          <button className="light" onClick={() => onIndex(index + 1)}>
            {index === 0 ? 'What happens?' : 'Next'} <Icon name="next" />
          </button>
        )}
      </div>
    </section>
  );
}
