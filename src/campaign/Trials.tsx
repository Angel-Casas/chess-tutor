/** The three kinds of chapter trial: walk an opening, find the historic combination, and duel the engine. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { useCoachDeps, useSettings } from '../settings';
import { ARROW } from '../ui/theme';
import { tryMove } from '../game/chessUtil';
import { describeSan } from '../repertoire/learn';
import { getEngine } from '../engine/engine';
import { chooseMove, opponentById } from '../opponents/opponents';
import { SpeakButton } from '../ui/SpeakButton';
import { StoryBoard } from './StoryBoard';
import { actOf, type Chapter, type Trial } from './story';
import { duelOutcome, replayFrom, sameSan, sealsFor } from './progress';
import { narrate } from './narrator';
import { ThinkingCard } from '../ui/thinking/ThinkingTiles';

export interface TrialResult {
  seals: number;
  /** Plain words for the narrator's epilogue. */
  performance: string;
}

type WalkTrial = Extract<Trial, { kind: 'walk' }>;
type ComboTrial = Extract<Trial, { kind: 'combo' }>;
type DuelTrial = Extract<Trial, { kind: 'duel' }>;

const colorName = (c: 'w' | 'b') => (c === 'w' ? 'White' : 'Black');
const isSide = (side: 'w' | 'b', ply: number) => (ply % 2 === 0) === (side === 'w');
const arrowFor = (fen: string, san: string, color: string) => {
  const m = tryMove(fen, san);
  return m ? [{ startSquare: m.from, endSquare: m.to, color }] : [];
};

/** The latest onComplete, so timers that report a result are not restarted by a parent re-render. */
function useLatest<T>(v: T) {
  const r = useRef(v);
  r.current = v;
  return r;
}

function useRing() {
  const [ring, setRing] = useState<{ square: string; id: number } | null>(null);
  return [ring, (square: string) => setRing((x) => ({ square, id: (x?.id ?? 0) + 1 }))] as const;
}

/** "Ask Gaspard": a Socratic nudge in the narrator's voice. AI when available, the chapter's written question otherwise. */
function AskNarrator({ chapter, fen, answerSan, question, onAsk }: { chapter: Chapter; fen: string; answerSan?: string; question: string; onAsk: () => void }) {
  const deps = useCoachDeps();
  const n = actOf(chapter).narrator;
  const [text, setText] = useState<{ fen: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = text && text.fen === fen ? text.text : null;
  const ask = async () => {
    onAsk();
    setBusy(true);
    try {
      const r = await narrate(deps, chapter, 'hint', { fen, answerSan, question });
      setText({ fen, text: r.value.text });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="story-ask">
      {shown ? (
        <blockquote className="story-whisper">
          <span className="story-whisper-name">{n.name}</span>
          {shown}
        </blockquote>
      ) : busy ? (
        <ThinkingCard active label={`${n.name} is thinking…`} />
      ) : (
        <button onClick={() => void ask()}>Ask {n.name}</button>
      )}
    </div>
  );
}

// ---- Walk ---------------------------------------------------------------------------------------

export function WalkTrialView({ chapter, trial, onComplete }: { chapter: Chapter; trial: WalkTrial; onComplete: (r: TrialResult) => void }) {
  const report = useLatest(onComplete);
  const { fens } = useMemo(() => replayFrom(trial.moves), [trial.moves]);
  const [pass, setPass] = useState<'guided' | 'between' | 'recall'>('guided');
  const [ply, setPly] = useState(0);
  const [misses, setMisses] = useState(0);
  const [missHere, setMissHere] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [ring, pop] = useRing();
  const finished = ply >= trial.moves.length;
  const yourTurn = !finished && isSide(trial.side, ply) && pass !== 'between';
  const expected = trial.moves[ply];
  const fen = fens[Math.min(ply, trial.moves.length)]!;

  // The opponent's moves play themselves.
  useEffect(() => {
    if (pass === 'between' || finished || yourTurn) return;
    const t = window.setTimeout(() => setPly((p) => p + 1), ply === 0 ? 600 : 800);
    return () => window.clearTimeout(t);
  }, [pass, finished, yourTurn, ply]);

  useEffect(() => {
    if (!finished) return;
    if (pass === 'guided') setPass('between');
    else if (pass === 'recall') {
      const t = window.setTimeout(
        () =>
          report.current({
            seals: sealsFor(trial, { misses }),
            performance: misses === 0 ? 'played every move from memory without a mistake' : `played it from memory with ${misses} wrong move${misses > 1 ? 's' : ''}`,
          }),
        900,
      );
      return () => window.clearTimeout(t);
    }
  }, [finished, pass, misses, trial, report]);

  const onMove = (from: string, to: string) => {
    if (!yourTurn || !expected) return;
    const m = tryMove(fen, { from, to, promotion: 'q' });
    if (!m) return;
    if (sameSan(m.san, expected)) {
      pop(m.to);
      setFeedback(null);
      setMissHere(0);
      setPly((p) => p + 1);
      return;
    }
    if (pass === 'guided') {
      setFeedback(`${m.san} is not the move of this story. Follow the gold arrow: ${expected}.`);
      return;
    }
    setMisses((x) => x + 1);
    setMissHere((x) => x + 1);
    setFeedback(missHere === 0 ? `Not ${m.san}. Remember the idea and try again.` : `The book plays ${expected} here. Follow the gold arrow.`);
  };

  const showArrow = yourTurn && !!expected && (pass === 'guided' || missHere >= 2);
  const last = ply > 0 ? tryMove(fens[ply - 1]!, trial.moves[ply - 1]!) : null;
  const yourTotal = trial.moves.filter((_, i) => isSide(trial.side, i)).length;
  const yourDone = trial.moves.slice(0, ply).filter((_, i) => isSide(trial.side, i)).length;
  const note = pass === 'guided' && yourTurn ? trial.notes?.[ply] : pass === 'recall' && last && ply > 0 && isSide(trial.side, ply - 1) ? trial.notes?.[ply - 1] : undefined;

  return (
    <>
      <div className="status-bar">
        <strong>{pass === 'guided' ? 'First, follow the arrows' : pass === 'between' ? 'Well played' : 'Now from memory'}</strong>
        <span className="muted">
          Your moves {pass === 'between' ? yourTotal : yourDone}/{yourTotal}
        </span>
      </div>
      <StoryBoard
        id={`story-${chapter.id}`}
        fen={fen}
        orientation={trial.side}
        canMove={yourTurn}
        onMove={onMove}
        arrows={showArrow ? arrowFor(fen, expected!, ARROW.book) : []}
        highlight={last ? [last.from, last.to] : []}
        ring={ring && last && ring.square === last.to ? ring : null}
      />
      <div className="learn-prompt" aria-live="polite">
        {pass === 'between' ? (
          <>
            <p>You have walked the line once with the arrows. Now play {colorName(trial.side)}’s moves without them. Mistakes here cost seals.</p>
            <button
              className="primary wide"
              onClick={() => {
                setPass('recall');
                setPly(0);
                setFeedback(null);
                setMissHere(0);
              }}
            >
              Play it from memory
            </button>
          </>
        ) : finished ? (
          <p className="muted">Line complete…</p>
        ) : yourTurn ? (
          pass === 'guided' ? (
            <p>
              <span className="learn-step">Your move</span> Play <strong className="san">{expected}</strong>: {describeSan(expected!)}.
            </p>
          ) : (
            <p>
              <span className="learn-step">Your move</span> Which move comes next?
            </p>
          )
        ) : (
          <p className="muted">
            <span className="learn-step">{colorName(trial.side === 'w' ? 'b' : 'w')}</span> replies {expected}…
          </p>
        )}
        {note && <p className="story-note">{note}</p>}
        {feedback && !finished && <p className="warn-text small">{feedback}</p>}
      </div>
    </>
  );
}

// ---- Combo --------------------------------------------------------------------------------------

export function ComboTrialView({ chapter, trial, onComplete }: { chapter: Chapter; trial: ComboTrial; onComplete: (r: TrialResult) => void }) {
  const report = useLatest(onComplete);
  const all = useMemo(() => [...trial.prelude, ...trial.solution], [trial]);
  const { fens } = useMemo(() => replayFrom(all), [all]);
  const start = trial.prelude.length;
  const [watched, setWatched] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [step, setStep] = useState(0);
  const [misses, setMisses] = useState(0);
  const [missHere, setMissHere] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [askedAt, setAskedAt] = useState(-1);
  const [feedback, setFeedback] = useState<string | null>(null);
  /** Set when the player found a different mate than the historical one. */
  const [ownMate, setOwnMate] = useState<{ fen: string; from: string; to: string } | null>(null);
  const [ring, pop] = useRing();
  const solving = watched >= start;
  const done = step >= trial.solution.length || !!ownMate;
  const yourTurn = solving && !done && step % 2 === 0;
  const ply = solving ? start + Math.min(step, trial.solution.length) : watched;
  const fen = ownMate?.fen ?? fens[ply]!;
  const expected = trial.solution[step];

  // Replay the game up to the moment.
  useEffect(() => {
    if (solving || !playing) return;
    const t = window.setTimeout(() => setWatched((w) => w + 1), watched === 0 ? 700 : start > 24 ? 520 : 820);
    return () => window.clearTimeout(t);
  }, [solving, playing, watched, start]);

  // Their replies in the solution play themselves.
  useEffect(() => {
    if (!solving || done || yourTurn) return;
    const t = window.setTimeout(() => setStep((s) => s + 1), 750);
    return () => window.clearTimeout(t);
  }, [solving, done, yourTurn]);

  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => {
      const slips = misses + hintsUsed;
      report.current({
        seals: sealsFor(trial, { misses, hintsUsed }),
        performance:
          (slips === 0 ? 'found the whole combination with no help and no mistakes' : `found the combination with ${misses} wrong move${misses === 1 ? '' : 's'} and ${hintsUsed} hint${hintsUsed === 1 ? '' : 's'}`) +
          (ownMate ? ', and even found a different checkmate than the one in history' : ''),
      });
    }, 1100);
    return () => window.clearTimeout(t);
  }, [done, misses, hintsUsed, ownMate, trial, report]);

  const onMove = (from: string, to: string) => {
    if (!yourTurn || !expected) return;
    const m = tryMove(fen, { from, to, promotion: 'q' });
    if (!m) return;
    if (sameSan(m.san, expected)) {
      pop(m.to);
      setFeedback(null);
      setMissHere(0);
      setStep((s) => s + 1);
      return;
    }
    if (m.san.includes('#')) {
      pop(m.to);
      setOwnMate({ fen: m.after, from: m.from, to: m.to });
      return;
    }
    setMisses((x) => x + 1);
    setMissHere((x) => x + 1);
    setFeedback(missHere === 0 ? `${m.san} lets them off the hook. Look for something more forcing.` : `History played ${expected}. Follow the gold arrow.`);
  };

  const userStep = Math.floor(step / 2);
  const lastPly = ply - 1;
  const last = ownMate ?? (lastPly >= 0 ? tryMove(fens[lastPly]!, all[lastPly]!) : null);
  const caption = !solving ? Object.entries(trial.captions ?? {}).filter(([k]) => Number(k) < watched).at(-1)?.[1] : undefined;
  const moveNo = (p: number) => `${Math.floor(p / 2) + 1}${p % 2 === 0 ? '.' : '...'}`;

  return (
    <>
      <div className="status-bar">
        <strong>{!solving ? 'The game so far' : done ? 'Combination complete' : 'Your moment'}</strong>
        <span className="muted">
          {!solving ? `Move ${Math.ceil(Math.max(watched, 1) / 2)} of ${Math.ceil(start / 2)}` : `Your moves ${Math.min(userStep, Math.ceil(trial.solution.length / 2))}/${Math.ceil(trial.solution.length / 2)}`}
        </span>
      </div>
      <StoryBoard
        id={`story-${chapter.id}`}
        fen={fen}
        orientation={trial.side}
        canMove={yourTurn}
        onMove={onMove}
        arrows={yourTurn && missHere >= 2 && expected ? arrowFor(fen, expected, ARROW.book) : []}
        highlight={last ? [last.from, last.to] : []}
        ring={ring && last && ring.square === last.to ? ring : null}
      />
      <div className="learn-prompt" aria-live="polite">
        {!solving ? (
          <>
            <p className="story-caption">{caption ?? 'Watch the game unfold.'}</p>
            <div className="row">
              <button onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</button>
              <button className="primary" onClick={() => setWatched(start)}>
                Skip to the moment
              </button>
            </div>
          </>
        ) : done ? (
          <p>
            <span className="badge v-best">Checkmate</span> {ownMate ? 'Your own mate! History will need rewriting.' : 'Exactly as it happened.'}
          </p>
        ) : yourTurn ? (
          <>
            <p>
              <span className="learn-step">
                {moveNo(ply)} {colorName(trial.side)} to play
              </span>
              {userStep === 0 ? 'Find the move that history remembers.' : 'Keep going. Find the next blow.'}
            </p>
            {feedback && <p className="warn-text small">{feedback}</p>}
            <AskNarrator
              key={step}
              chapter={chapter}
              fen={fen}
              answerSan={expected}
              question={trial.hints[userStep] ?? trial.hints[0]!}
              onAsk={() => {
                if (askedAt !== step) {
                  setAskedAt(step);
                  setHintsUsed((h) => h + 1);
                }
              }}
            />
          </>
        ) : (
          <p className="muted">
            <span className="learn-step">{moveNo(ply)}</span> They reply {expected}…
          </p>
        )}
      </div>
    </>
  );
}

// ---- Duel ---------------------------------------------------------------------------------------

export function DuelTrialView({ chapter, trial, onComplete }: { chapter: Chapter; trial: DuelTrial; onComplete: (r: TrialResult) => void }) {
  const report = useLatest(onComplete);
  const { settings } = useSettings();
  const deps = useCoachDeps();
  const n = actOf(chapter).narrator;
  const [moves, setMoves] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [hintIdx, setHintIdx] = useState(-1);
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [ring, pop] = useRing();
  const reported = useRef(false);

  const game = useMemo(() => {
    const c = trial.fen ? new Chess(trial.fen) : new Chess();
    for (const m of moves) c.move(m);
    return c;
  }, [moves, trial.fen]);
  const fen = game.fen();
  const outcome = duelOutcome(game, trial.side);
  const firstIsYours = (trial.fen?.split(' ')[1] ?? 'w') === trial.side;
  const yourMoves = moves.filter((_, i) => (i % 2 === 0) === firstIsYours).length;
  const max = trial.maxMoves;
  const over = !!outcome || !!failed;
  const yourTurn = !over && game.turn() === trial.side && !thinking;

  // Either full strength, or whichever opponent the player has picked in Play.
  const rival = opponentById(trial.strength === 'full' ? 'engine' : settings.opponentId);

  // The engine answers.
  useEffect(() => {
    if (over || game.turn() === trial.side) return;
    let live = true;
    setThinking(true);
    const t = window.setTimeout(() => {
      chooseMove(getEngine(), fen, moves, { ...rival, book: 0 })
        .then((uci) => {
          if (!live) return;
          const m = uci ? tryMove(fen, uci) : null;
          if (m) setMoves((ms) => [...ms, m.san]);
          else setEngineError('The engine did not answer. Try again.');
        })
        .catch(() => live && setEngineError('The engine could not start in this browser.'))
        .finally(() => live && setThinking(false));
    }, 450);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // rival comes from settings and only matters for the next move; fen identifies the position.
  }, [fen, over, attempt]);

  // Goal checks.
  useEffect(() => {
    if (failed || reported.current) return;
    if (trial.goal === 'mate') {
      if (outcome?.result === 'win') {
        reported.current = true;
        window.setTimeout(
          () => report.current({ seals: sealsFor(trial, { movesUsed: yourMoves, hintsUsed }), performance: `delivered checkmate in ${yourMoves} moves${hintsUsed ? ` with ${hintsUsed} hint${hintsUsed > 1 ? 's' : ''}` : ''}` }),
          1200,
        );
      } else if (outcome) setFailed(`${outcome.reason} The king escaped. Try again.`);
      else if (max && yourMoves >= max && game.turn() === trial.side) setFailed(`${max} moves and no mate yet. Try a tighter box.`);
    } else if (outcome) {
      if (outcome.result === 'loss') setFailed(`${outcome.reason} The machine wins this time.`);
      else {
        reported.current = true;
        window.setTimeout(
          () =>
            report.current({
              seals: sealsFor(trial, { result: outcome.result as 'win' | 'draw' }),
              performance: outcome.result === 'win' ? `beat the machine by checkmate in ${yourMoves} moves` : `held the machine to a draw (${outcome.reason.toLowerCase().replace(/\.$/, '')})`,
            }),
          1400,
        );
      }
    }
  }, [outcome, failed, trial, yourMoves, max, game, hintsUsed, report]);

  const onMove = (from: string, to: string) => {
    if (!yourTurn) return;
    const m = tryMove(fen, { from, to, promotion: 'q' });
    if (!m) return;
    pop(m.to);
    setHintText(null);
    setMoves((ms) => [...ms, m.san]);
  };

  const retry = () => {
    reported.current = false;
    setMoves([]);
    setFailed(null);
    setEngineError(null);
    setHintText(null);
    setAttempt((a) => a + 1);
    getEngine().newGame();
  };

  const askHint = async () => {
    const i = (hintIdx + 1) % trial.hints.length;
    setHintIdx(i);
    setHintsUsed((h) => h + 1);
    const r = await narrate(deps, chapter, 'hint', { fen, question: trial.hints[i] });
    setHintText(r.value.text);
  };

  const last = game.history({ verbose: true }).at(-1) ?? null;

  return (
    <>
      <div className="status-bar">
        <strong>{failed ? 'Not this time' : outcome ? outcome.reason : thinking ? `${n.name} is thinking…` : yourTurn ? 'Your move' : '…'}</strong>
        <span className="muted">{max ? `Your moves ${yourMoves}/${max}` : `Move ${Math.floor(moves.length / 2) + 1}`}</span>
      </div>
      <StoryBoard
        id={`story-${chapter.id}`}
        fen={fen}
        orientation={trial.side}
        canMove={yourTurn}
        onMove={onMove}
        highlight={last ? [last.from, last.to] : []}
        ring={ring && last && ring.square === last.to ? ring : null}
      />
      <div className="learn-prompt" aria-live="polite">
        {engineError && <p className="err small">{engineError}</p>}
        {failed ? (
          <>
            <p className="warn-text">{failed}</p>
            <button className="primary wide" onClick={retry}>
              Try again
            </button>
          </>
        ) : (
          <>
            {hintText && (
              <blockquote className="story-whisper">
                <span className="story-whisper-name">{n.name}</span>
                {hintText}
                <SpeakButton text={hintText} />
              </blockquote>
            )}
            <div className="row">
              <button onClick={() => void askHint()} disabled={over}>
                Ask {n.name}
              </button>
              {trial.goal === 'survive' && (
                <button onClick={() => setFailed('You resigned. The machine bows politely.')} disabled={over}>
                  Resign
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
