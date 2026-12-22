/**
 * The coach's lesson: the game stops and the board acts out a few short steps.
 * `useLessonBoard` drives the board; `CoachStop` is the words and buttons under it, around the coach's figure. Nothing here ever scrolls.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { LessonStep } from '../coach/lesson';
import { Icon } from './icons';
import { ARROW, HL, TONES } from './theme';
import type { BoardArrow } from './BoardArrows';

const FIRST_MOVE_MS = 700;
const MOVE_MS = 850;
/** When the text names each move, the tiles need time to land on one before the next is played. */
const NAMED_MOVE_MS = 1300;
const FIRST_LINK_MS = 350;
const LINK_MS = 1000;

export interface LessonBoard {
  fen: string;
  arrows: BoardArrow[];
  squares: Record<string, CSSProperties>;
  /** Words lit up right now, as indexes into the step's links. */
  lit: number[];
  /** Shows one word on its own; the same word again brings them all back. */
  focus: (link: number) => void;
}

interface Stage {
  step: LessonStep | null;
  /** Moves played so far. */
  n: number;
  /** Words lit so far, once the moves are done. */
  said: number;
  only: number | null;
}

/** What the board shows for a step: its opening position, then its moves one by one, then what each word points at. */
export function useLessonBoard(step: LessonStep | null): LessonBoard | null {
  const [state, setState] = useState<Stage>({ step: null, n: 0, said: 0, only: null });
  const { n, said, only } = state.step === step ? state : { n: 0, said: 0, only: null };
  const total = step?.play?.length ?? 0;
  const links = useMemo(() => step?.links ?? [], [step]);
  /** Words that point at the finished position, rather than at a move along the way. */
  const after = useMemo(() => links.flatMap((l, i) => (l.ply === undefined ? [i] : [])), [links]);
  const named = after.length < links.length;
  useEffect(() => {
    if (!step || only !== null || (n >= total && said >= after.length)) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = still ? { n: total, said: after.length } : n < total ? { n: n + 1, said: 0 } : { n, said: said + 1 };
    const wait = still ? 0 : n < total ? (n === 0 ? FIRST_MOVE_MS : named ? NAMED_MOVE_MS : MOVE_MS) : said === 0 ? (named ? NAMED_MOVE_MS : FIRST_LINK_MS) : LINK_MS;
    const t = window.setTimeout(() => setState({ step, only: null, ...next }), wait);
    return () => window.clearTimeout(t);
  }, [step, n, said, only, total, after, named]);
  const focus = useCallback(
    (i: number) => setState((s) => ({ step, n: total, said: after.length, only: s.step === step && s.only === i ? null : i })),
    [step, total, after],
  );
  return useMemo(() => {
    if (!step) return null;
    const at = only !== null ? (links[only]?.ply ?? total) : n;
    const settled = n >= total;
    let lit: number[];
    if (only !== null) lit = [only];
    else if (settled && said > 0) lit = named ? [after[said - 1]!] : after.slice(0, said);
    else lit = links.flatMap((l, i) => (l.ply !== undefined && l.ply === n ? [i] : []));
    const squares: Record<string, CSSProperties> = {};
    const last = at > 0 ? step.play![at - 1]! : null;
    if (last) {
      squares[last.from] = HL.last;
      squares[last.to] = HL.lastTo;
    }
    // Outlines and arrows remain for whatever no word points at.
    const covered = new Set(links.flatMap((l) => [l.square, ...(l.ray ? [l.ray.from, l.ray.to] : [])]));
    if (settled && only === null) for (const s of step.hot ?? []) if (!covered.has(s)) squares[s] = { ...squares[s], ...HL.hot };
    for (const i of lit) squares[links[i]!.square] = { background: `color-mix(in oklch, ${TONES[links[i]!.tone]} 32%, transparent)` };
    const drawn = (a: { from: string; to: string }) => links.some((l) => l.ray?.from === a.from && l.ray.to === a.to);
    return {
      fen: last?.fen ?? step.fen,
      squares,
      lit,
      focus,
      arrows:
        settled && only === null
          ? (step.arrows ?? []).filter((a) => !drawn(a)).map((a) => ({ startSquare: a.from, endSquare: a.to, color: a.kind === 'better' ? ARROW.best : ARROW.played }))
          : [],
    };
  }, [step, n, said, only, total, links, after, named, focus]);
}

/** The step's text, with every linked word a control that shows it on the board. */
function Words({ step, lit, onFocus }: { step: LessonStep; lit: number[]; onFocus: (i: number) => void }) {
  const parts: ReactNode[] = [];
  let at = 0;
  (step.links ?? []).forEach((l, i) => {
    parts.push(step.text.slice(at, l.start));
    const style = { '--tone': TONES[l.tone] } as CSSProperties;
    parts.push(
      // Not a <button>: browsers lay those out as blocks, which breaks the lines around them.
      <span
        key={i}
        role="button"
        tabIndex={0}
        className={`word${lit.includes(i) ? ' lit' : ''}`}
        style={style}
        onClick={() => onFocus(i)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onFocus(i);
        }}
      >
        {step.text.slice(l.start, l.end)}
      </span>,
    );
    at = l.end;
  });
  parts.push(step.text.slice(at));
  return <>{parts}</>;
}

interface Props {
  steps: LessonStep[];
  index: number;
  lit: number[];
  onFocus: (link: number) => void;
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

export function CoachStop({ steps, index, lit, onFocus, onIndex, onWhy, asking, note, onTakeBack, onLeave, leaveLabel }: Props) {
  const step = steps[index]!;
  const end = index === steps.length - 1;
  return (
    <section className="coach-stop" aria-label="Coach">
      <div className="steps" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
        {steps.map((_, i) => (
          <i key={i} className={i <= index ? 'on' : ''} />
        ))}
      </div>
      <p className={asking ? 'waiting' : undefined} aria-live="polite">
        {asking ? 'The coach is thinking…' : <Words step={step} lit={lit} onFocus={onFocus} />}
      </p>
      <div className="stop-extra">
        {note && <span>{note}</span>}
        {end && onWhy && !asking && <button onClick={onWhy}>Explain it in words</button>}
      </div>
      <div className="stop-actions" data-coach-floor>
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
