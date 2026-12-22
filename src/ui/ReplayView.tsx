/**
 * "Second chance": go back to the move where a game turned and play it again against the engine
 * until you find a better path. The tutor asks a question first, offers hints in steps, and explains
 * why a try fails. At the end, two timelines show the game you played and the one you just found.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Color } from 'chess.js';
import { ARROW, BOARD, HL } from './theme';
import { BoardArrows, type BoardArrow } from './BoardArrows';
import type { AnalysisRecord, GameRecord } from '../db/db';
import type { MoveAnalysis } from '../coach/types';
import { VERDICT_LABEL } from '../coach/classify';
import { COACH_DEPTH, buildMoveAnalysis, toWhite } from '../coach/analyze';
import { getEngine } from '../engine/engine';
import { formatEval, scoreToCp, type AnalysisResult } from '../engine/uci';
import { detectPhase, pvToSan, tryMove, uciToMove } from '../game/chessUtil';
import { explainMove, hint, type CoachResult } from '../ai/coach';
import type { ExplainMoveOutput, HintOutput } from '../ai/prompts';
import { useCoachDeps } from '../settings';
import { Explanation } from './Explanation';
import { SourceNote } from './CoachPanel';
import { ThinkingCard } from './thinking/ThinkingTiles';
import { SpeakButton } from './SpeakButton';
import {
  REPLAY_MOVES,
  chartPoint,
  gameEvalAt,
  judgeReplayMove,
  moveNo,
  playerCp,
  replayStars,
  tutorQuestion,
  type MoveJudgement,
} from '../replay/replay';
import { saveReplay, type ReplayResult } from '../replay/store';
import './replay.css';

type Phase = 'move' | 'checking' | 'fails' | 'engine' | 'done';
interface Ply {
  san: string;
  uci: string;
  by: 'you' | 'them';
  judgement?: MoveJudgement;
}

const pawns = (cp: number) => (cp / 100).toFixed(1);
const fmtYou = (cp: number) => formatEval(cp); // already from the player's point of view

export function ReplayView({
  game,
  analysis,
  start,
  next,
  onNext,
  onExit,
}: {
  game: GameRecord;
  analysis: AnalysisRecord;
  start: MoveAnalysis;
  /** The game's next position worth a replay, if any. */
  next: MoveAnalysis | null;
  onNext: () => void;
  onExit: () => void;
}) {
  const deps = useCoachDeps();
  const color: Color = game.playerColor;
  const orientation = color === 'w' ? 'white' : 'black';

  const [run, setRun] = useState(0); // bump to restart
  const [fen, setFen] = useState(start.fenBefore); // what the board shows
  const [baseFen, setBaseFen] = useState(start.fenBefore); // the position you are to move in
  const [phase, setPhase] = useState<Phase>('move');
  const [line, setLine] = useState<Ply[]>([]);
  const [yours, setYours] = useState<MoveAnalysis[]>([]);
  const [feedback, setFeedback] = useState<{ a: MoveAnalysis; j: MoveJudgement; reply: string | null } | null>(null);
  const [takeBacks, setTakeBacks] = useState(0);
  const [hints, setHints] = useState(0);
  const [shown, setShown] = useState(false);
  const [hintStep, setHintStep] = useState(0); // 0 none, 1 coach question, 2 piece, 3 move
  const [hintRes, setHintRes] = useState<CoachResult<HintOutput> | null>(null);
  const [why, setWhy] = useState<CoachResult<ExplainMoveOutput> | null>(null);
  const [busy, setBusy] = useState(false);
  const [best, setBest] = useState<{ fen: string; uci: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [result, setResult] = useState<ReplayResult | null>(null);
  const [ring, setRing] = useState<{ square: string; id: number } | null>(null);

  const cache = useRef(new Map<string, Promise<AnalysisResult>>());
  const alive = useRef(0);
  const getBefore = useCallback((f: string) => {
    let p = cache.current.get(f);
    if (!p) {
      p = getEngine().analyze(f, { depth: COACH_DEPTH, multipv: 3 });
      cache.current.set(f, p);
    }
    return p;
  }, []);

  // (Re)start from the turning point.
  useEffect(() => {
    alive.current++;
    setFen(start.fenBefore);
    setBaseFen(start.fenBefore);
    setPhase('move');
    setLine([]);
    setYours([]);
    setFeedback(null);
    setTakeBacks(0);
    setHints(0);
    setShown(false);
    setHintStep(0);
    setHintRes(null);
    setWhy(null);
    setSelected(null);
    setLastMove(null);
    setResult(null);
    setBest(null);
    void getBefore(start.fenBefore);
  }, [start, run, getBefore]);

  // Know the best move for the position you're in (for the hint ladder), without showing it.
  useEffect(() => {
    if (phase !== 'move') return;
    const my = alive.current;
    void getBefore(baseFen).then((r) => {
      const uci = r.lines[0]?.pv[0] ?? r.bestmove;
      if (uci && my === alive.current) setBest({ fen: baseFen, uci });
    });
  }, [baseFen, phase, getBefore]);

  const plyNow = start.ply + line.length;
  const isFirst = yours.length === 0;
  const bestHere = best && best.fen === baseFen ? best.uci : null;

  const finish = useCallback(
    async (accepted: MoveAnalysis[], path: Ply[], help: { takeBacks: number; hints: number; shown: boolean }) => {
      setPhase('done');
      const last = accepted[accepted.length - 1]!;
      const replayCp = playerCp(last.evalAfterWhite, color);
      const g = gameEvalAt(analysis.moves, last.ply, color);
      const rec = await saveReplay({
        gameId: game.id,
        ply: start.ply,
        stars: replayStars(help),
        replayCp,
        gameCp: g?.cp ?? playerCp(start.evalAfterWhite, color),
        line: path.map((p) => p.san),
      });
      // Show this run's stars even if an earlier run did better.
      setResult({ ...rec, stars: replayStars(help), replayCp, gameCp: g?.cp ?? rec.gameCp, line: path.map((p) => p.san) });
    },
    [analysis.moves, color, game.id, start],
  );

  const submit = async (from: string, to: string) => {
    if (phase !== 'move') return;
    const m = tryMove(baseFen, { from, to, promotion: 'q' });
    if (!m) return;
    const my = alive.current;
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    setSelected(null);
    setFen(m.after);
    setLastMove({ from: m.from, to: m.to });
    setPhase('checking');
    setHintRes(null);
    setWhy(null);
    const before = await getBefore(baseFen);
    const over = new Chess(m.after).isGameOver();
    const after = over ? null : await getEngine().analyze(m.after, { depth: COACH_DEPTH, multipv: 1 });
    if (my !== alive.current) return;
    const a = buildMoveAnalysis({ ply: plyNow, fenBefore: baseFen, playedUci: uci, before, after });
    if (!a) return;
    const j = judgeReplayMove({ isFirst, playedUci: uci, gameUci: start.uci, cpLoss: a.cpLoss });
    const replyUci = after?.lines[0]?.pv[0] ?? after?.bestmove ?? null;

    if (j === 'game-move' || j === 'fails') {
      setFeedback({ a, j, reply: replyUci });
      setPhase('fails');
      return;
    }

    const path: Ply[] = [...line, { san: a.san, uci, by: 'you', judgement: j }];
    const accepted = [...yours, a];
    setLine(path);
    setYours(accepted);
    setFeedback({ a, j, reply: null });
    setHintStep(0);
    setRing({ square: m.to, id: Date.now() });
    const help = { takeBacks, hints, shown };

    if (over || accepted.length >= REPLAY_MOVES || !replyUci) {
      await finish(accepted, path, help);
      return;
    }

    // The engine answers at full strength: a real test of the new path.
    setPhase('engine');
    await new Promise((r) => setTimeout(r, 550));
    if (my !== alive.current) return;
    const reply = uciToMove(m.after, replyUci);
    if (!reply) {
      await finish(accepted, path, help);
      return;
    }
    const path2: Ply[] = [...path, { san: reply.san, uci: replyUci, by: 'them' }];
    setLine(path2);
    setFen(reply.after);
    setBaseFen(reply.after);
    setLastMove({ from: reply.from, to: reply.to });
    if (new Chess(reply.after).isGameOver()) {
      await finish(accepted, path2, help);
      return;
    }
    void getBefore(reply.after);
    setPhase('move');
  };

  const takeBack = () => {
    setTakeBacks((n) => n + 1);
    setFen(baseFen);
    setLastMove(null);
    setFeedback(null);
    setPhase('move');
  };

  const onHint = async () => {
    const step = hintStep + 1;
    setHintStep(step);
    setHints((n) => n + 1);
    if (step === 1) {
      setBusy(true);
      try {
        const r = await getBefore(baseFen);
        const top = r.lines[0];
        const uci = top?.pv[0] ?? r.bestmove;
        if (!top || !uci) return;
        const stm = baseFen.split(' ')[1] as Color;
        setHintRes(
          await hint(deps, {
            fen: baseFen,
            ply: plyNow,
            bestUci: uci,
            bestLineSan: pvToSan(baseFen, top.pv, 6),
            evalWhite: toWhite(scoreToCp(top.score), stm),
            phase: detectPhase(baseFen, plyNow),
          }),
        );
      } finally {
        setBusy(false);
      }
    }
    if (step >= 3) setShown(true);
  };

  const onWhy = async (a: MoveAnalysis) => {
    setBusy(true);
    try {
      setWhy(await explainMove(deps, a));
    } finally {
      setBusy(false);
    }
  };

  // ---- board ----------------------------------------------------------------------
  const canMove = phase === 'move';
  const legalTargets = useCallback(
    (sq: string) => {
      try {
        return new Chess(baseFen).moves({ square: sq as never, verbose: true }).map((m) => m.to as string);
      } catch {
        return [];
      }
    },
    [baseFen],
  );
  const onSquareClick = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (!canMove) return;
    if (selected && legalTargets(selected).includes(square)) {
      void submit(selected, square);
      return;
    }
    setSelected(piece && piece.pieceType[0] === color ? square : null);
  };

  const squareStyles = useMemo(() => {
    const s: Record<string, CSSProperties> = {};
    if (lastMove) {
      s[lastMove.from] = HL.last;
      s[lastMove.to] = HL.lastTo;
    }
    if (canMove && hintStep >= 2 && bestHere) s[bestHere.slice(0, 2)] = HL.mark;
    if (selected) {
      s[selected] = HL.selected;
      for (const t of legalTargets(selected)) s[t] = HL.target;
    }
    return s;
  }, [lastMove, canMove, hintStep, bestHere, selected, legalTargets]);

  const arrows = useMemo(() => {
    const out: BoardArrow[] = [];
    const arrow = (uci: string, c: string) => out.push({ startSquare: uci.slice(0, 2), endSquare: uci.slice(2, 4), color: c });
    if (phase === 'move' && isFirst && baseFen === start.fenBefore) arrow(start.uci, ARROW.played);
    if (phase === 'move' && hintStep >= 3 && bestHere) arrow(bestHere, ARROW.best);
    if (phase === 'fails' && feedback?.reply) arrow(feedback.reply, ARROW.played);
    return out;
  }, [phase, isFirst, baseFen, start, hintStep, bestHere, feedback]);

  // ---- text -------------------------------------------------------------------------
  const before = playerCp(start.evalBeforeWhite, color);
  const afterGame = playerCp(start.evalAfterWhite, color);
  const intro =
    `${moveNo(start.ply)} ${start.san} was the turning point. The position went from ${fmtYou(before)} to ${fmtYou(afterGame)}: ` +
    `about ${pawns(start.cpLoss)} pawns thrown away. Find a better path and hold it for ${REPLAY_MOVES} moves against the engine.`;
  const question = tutorQuestion(start);
  const replySan = feedback?.reply ? (uciToMove(feedback.a.fenAfter, feedback.reply)?.san ?? null) : null;
  const gameLine = useMemo(() => {
    const out: string[] = [];
    for (let i = start.ply; i < Math.min(game.sanMoves.length, start.ply + REPLAY_MOVES * 2); i++) out.push(game.sanMoves[i]!);
    return out;
  }, [game.sanMoves, start.ply]);

  return (
    <div className="screen replay">
      <div className="row space">
        <button onClick={onExit}>← Back to the game</button>
        <button onClick={() => setRun((n) => n + 1)} disabled={phase === 'checking' || phase === 'engine'}>
          Start over
        </button>
      </div>
      <div className="replay-kicker">Second chance</div>
      <h2>
        Rewrite {moveNo(start.ply)} {start.san}
      </h2>

      <div className="board-wrap">
        <Chessboard
          options={{
            ...BOARD,
            id: 'replay',
            position: fen,
            boardOrientation: orientation,
            allowDragging: canMove,
            canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === color,
            onPieceDrop: ({ sourceSquare, targetSquare }) => {
              if (!targetSquare || !canMove || !legalTargets(sourceSquare).includes(targetSquare)) return false;
              void submit(sourceSquare, targetSquare);
              return true;
            },
            onSquareClick,
            squareStyles,
          }}
        />
        <BoardArrows arrows={arrows} orientation={orientation} ring={ring} />
      </div>

      <Progress done={yours.length} />

      <section className="tutor" aria-live="polite">
        {phase !== 'done' && isFirst && phase !== 'fails' && (
          <>
            <p>
              <span className={`badge v-${start.verdict}`}>{VERDICT_LABEL[start.verdict]}</span> {intro}
            </p>
            <p className="tutor-q">
              <SpeakButton text={`${intro} ${question}`} />
              <span>{question}</span>
            </p>
            <p className="muted small">The red arrow is what you played in the game.</p>
          </>
        )}

        {phase === 'checking' && <p className="muted">The engine is checking your move…</p>}

        {phase === 'fails' && feedback && (
          <>
            <p>
              {feedback.j === 'game-move' ? (
                <>
                  <span className="badge v-blunder">Same as the game</span> That's the move you played.
                  {replySan ? ` The engine answers ${replySan} (red), and you are back where things went wrong.` : ''} Look for something else.
                </>
              ) : (
                <>
                  <span className={`badge v-${feedback.a.verdict}`}>{VERDICT_LABEL[feedback.a.verdict]}</span> {feedback.a.san} gives about{' '}
                  {pawns(feedback.a.cpLoss)} pawns away
                  {replySan ? `: the engine answers ${replySan} (red).` : '.'} Take it back and look again.
                </>
              )}
            </p>
            <div className="row">
              <button className="primary" onClick={takeBack}>
                Take it back
              </button>
              {feedback.j === 'fails' && (
                <button onClick={() => void onWhy(feedback.a)} disabled={busy}>
                  {busy ? 'Thinking…' : 'Why does it fail?'}
                </button>
              )}
            </div>
            <ThinkingCard active={busy} />
          </>
        )}

        {(phase === 'move' || phase === 'engine') && !isFirst && feedback && (
          <p>
            <span className="badge v-best">{feedback.j === 'loose' ? 'Holds' : 'Good'}</span>{' '}
            {yours.length === 1 ? `${feedback.a.san}: that's the better path.` : `${feedback.a.san} keeps it together.`}
            {feedback.j === 'loose' ? ` A little loose (−${pawns(feedback.a.cpLoss)}), but it holds.` : ''}{' '}
            {phase === 'engine' ? 'The engine is answering…' : `Now ${fmtYou(playerCp(feedback.a.evalAfterWhite, color))}. Your move.`}
          </p>
        )}

        {phase === 'move' && (
          <div className="row">
            <button onClick={() => void onHint()} disabled={busy || hintStep >= 3 || !bestHere}>
              {busy ? 'Thinking…' : hintStep === 0 ? 'Ask the coach' : hintStep === 1 ? 'Which piece?' : 'Show me'}
            </button>
          </div>
        )}
        {phase === 'move' && <ThinkingCard active={busy} />}
        {phase === 'move' && hintStep >= 2 && <p className="muted small">{hintStep === 2 ? 'The piece to move is marked in gold.' : 'The green arrow shows the move.'}</p>}

        {hintRes && phase === 'move' && (
          <div className="card">
            <SpeakButton text={`Coach: ${hintRes.value.hint}`} />
            <strong>Coach:</strong> {hintRes.value.hint}
            <SourceNote r={hintRes} />
          </div>
        )}
        {why && phase === 'fails' && (
          <div className="card">
            <Explanation e={why.value} />
            <SourceNote r={why} />
          </div>
        )}

        {phase === 'done' && (
          <Finish
            result={result}
            first={yours[0] ?? null}
            busy={busy}
            why={why}
            onWhy={(a) => void onWhy(a)}
            hasNext={!!next}
            onAgain={() => setRun((n) => n + 1)}
            onNext={onNext}
            onExit={onExit}
          />
        )}
      </section>

      {line.length > 0 && (
        <div className="replay-lines small">
          <div>
            <span className="replay-key you" aria-hidden /> <strong>Your replay:</strong> <MoveRun plies={line.map((p) => p.san)} from={start.ply} />
          </div>
          <div className="muted">
            <span className="replay-key game" aria-hidden /> In the game: <MoveRun plies={gameLine.slice(0, Math.max(line.length, 2))} from={start.ply} />
          </div>
        </div>
      )}

      <Timelines analysis={analysis} color={color} start={start} yours={yours} />
    </div>
  );
}

function Progress({ done }: { done: number }) {
  return (
    <div className="replay-progress" aria-label={`${done} of ${REPLAY_MOVES} moves held`}>
      {Array.from({ length: REPLAY_MOVES }, (_, i) => (
        <span key={i} className={i < done ? 'on' : ''} />
      ))}
      <span className="muted small">
        {done}/{REPLAY_MOVES} moves held
      </span>
    </div>
  );
}

function MoveRun({ plies, from }: { plies: string[]; from: number }) {
  return (
    <span className="move-run">
      {plies.map((san, i) => {
        const ply = from + i;
        const label = ply % 2 === 0 ? `${Math.floor(ply / 2) + 1}. ` : i === 0 ? `${Math.floor(ply / 2) + 1}… ` : '';
        return (
          <span key={i}>
            {label}
            {san}{' '}
          </span>
        );
      })}
    </span>
  );
}

function Finish({
  result,
  first,
  busy,
  why,
  onWhy,
  hasNext,
  onAgain,
  onNext,
  onExit,
}: {
  result: ReplayResult | null;
  first: MoveAnalysis | null;
  busy: boolean;
  why: CoachResult<ExplainMoveOutput> | null;
  onWhy: (a: MoveAnalysis) => void;
  hasNext: boolean;
  onAgain: () => void;
  onNext: () => void;
  onExit: () => void;
}) {
  if (!result) return <p className="muted">Saving…</p>;
  const gain = result.replayCp - result.gameCp;
  // Mate scores are ±10 000: a pawn count would be meaningless.
  const mateInGame = result.gameCp <= -9000 && result.replayCp > -9000;
  const verdict = result.stars === 3 ? 'Found it on your own.' : result.stars === 2 ? 'Found it with a little help.' : 'Found it with help. Try it again tomorrow from memory.';
  return (
    <div className="replay-done">
      <div className="stars" aria-label={`${result.stars} of 3 stars`}>
        {[1, 2, 3].map((n) => (
          <span key={n} className={n <= result.stars ? 'on' : ''} style={{ animationDelay: `${n * 120}ms` }}>
            ★
          </span>
        ))}
      </div>
      <h3>Timeline rewritten</h3>
      <p>{verdict}</p>
      <div className="stats replay-compare">
        <div>
          <div className="big">{fmtYou(result.gameCp)}</div>
          <div className="muted">in the game</div>
        </div>
        <div>
          <div className="big v-best">{fmtYou(result.replayCp)}</div>
          <div className="muted">your replay</div>
        </div>
        <div>
          {mateInGame ? (
            <>
              <div className="big v-best">Mate</div>
              <div className="muted">avoided</div>
            </>
          ) : (
            <>
              <div className={`big ${gain >= 0 ? 'v-best' : 'v-mistake'}`}>
                {gain >= 0 ? '+' : '−'}
                {pawns(Math.abs(gain))}
              </div>
              <div className="muted">pawns {gain >= 0 ? 'saved' : 'behind'}</div>
            </>
          )}
        </div>
      </div>
      <ThinkingCard active={busy} />
      {first && (
        <p className="small">
          The move that changes the game is <strong>{first.san}</strong>. {result.attempts > 1 ? `Replays of this moment: ${result.attempts}.` : ''}
        </p>
      )}
      <div className="row">
        {first && (
          <button onClick={() => onWhy(first)} disabled={busy}>
            {busy ? 'Thinking…' : `Why ${first.san}?`}
          </button>
        )}
        <button onClick={onAgain}>Play it again</button>
        {hasNext ? (
          <button className="primary" onClick={onNext}>
            Next moment
          </button>
        ) : (
          <button className="primary" onClick={onExit}>
            Done
          </button>
        )}
      </div>
      {why && (
        <div className="card">
          <Explanation e={why.value} />
          <SourceNote r={why} />
        </div>
      )}
    </div>
  );
}

/** Two timelines: the game as you played it, and the path you just found, branching at the turning point. */
function Timelines({ analysis, color, start, yours }: { analysis: AnalysisRecord; color: Color; start: MoveAnalysis; yours: MoveAnalysis[] }) {
  const W = 320;
  const H = 110;
  const lo = Math.max(0, start.ply - 12);
  const hi = start.ply + REPLAY_MOVES * 2 + 2;
  const game = analysis.moves.filter((m) => m.color === color && m.ply >= lo && m.ply <= hi).map((m) => chartPoint(m.ply, m.evalAfterWhite, color));
  const branch = [chartPoint(start.ply - 0.5, start.evalBeforeWhite, color), ...yours.map((m) => chartPoint(m.ply, m.evalAfterWhite, color))];
  const x = (ply: number) => ((ply - lo) / Math.max(1, hi - lo)) * (W - 16) + 8;
  const y = (v: number) => H / 2 - (v / 6) * (H / 2 - 8);
  const path = (pts: { ply: number; v: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.ply).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
  const tp = chartPoint(start.ply, start.evalAfterWhite, color);
  return (
    <figure className="timelines">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your evaluation in the game and in your replay">
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="zero" />
        <text x={4} y={12} className="axis">
          better for you
        </text>
        <text x={4} y={H - 4} className="axis">
          worse
        </text>
        <line x1={x(start.ply)} x2={x(start.ply)} y1={4} y2={H - 4} className="tp-line" />
        {game.length > 1 && <path d={path(game)} className="game-line" />}
        {branch.length > 1 && <path key={branch.length} d={path(branch)} className="you-line" pathLength={1} />}
        <circle cx={x(tp.ply)} cy={y(tp.v)} r={4} className="tp-dot" />
      </svg>
      <figcaption className="small muted">
        <span className="replay-key game" aria-hidden /> The game <span className="replay-key you" aria-hidden /> Your replay · the line marks{' '}
        {moveNo(start.ply)} {start.san}
      </figcaption>
    </figure>
  );
}
