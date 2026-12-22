import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { ARROW, BOARD, HL } from './theme';
import { Chess, type Color } from 'chess.js';
import { db } from '../db/db';
import {
  conflicts,
  coveredReplies,
  dueLines,
  gradeLine,
  isPlayerPly,
  judgeTrainMove,
  moveLabel,
  newLine,
  placeLine,
  playerMoves,
  replay,
  START_FEN,
  type MoveCheck,
  type RepLine,
} from '../repertoire/repertoire';
import { checkMove, topMoves, type Suggestion } from '../repertoire/check';
import { schedule, DAY } from '../drills/srs';
import { identifyOpening, OPENINGS, type Opening } from '../game/openings';
import { continuations, describeSan, mainOpenings, openingSide, searchOpenings } from '../repertoire/learn';
import { BoardArrows } from './BoardArrows';
import { IdeasLine, IdeasToggle, ideaArrows, useIdeas } from './Ideas';
import { isError, VERDICT_LABEL } from '../coach/classify';
import { tryMove } from '../game/chessUtil';
import { explainOpening, type CoachResult } from '../ai/coach';
import type { OpeningOutput } from '../ai/prompts';
import { useCoachDeps, useSettings } from '../settings';
import { SourceNote } from './CoachPanel';
import { ThinkingCard } from './thinking/ThinkingTiles';
import { SpeakButton } from './SpeakButton';

type View = { kind: 'list' } | { kind: 'build'; base?: RepLine } | { kind: 'train'; line: RepLine | null } | { kind: 'learn' };

const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black');

function fmtDue(ms: number) {
  if (ms <= 0) return 'due now';
  if (ms < DAY) return `due in ${Math.ceil(ms / 3_600_000)} h`;
  return `due in ${Math.round(ms / DAY)} d`;
}

/** Short "1. e4 e5 2. Nf3" rendering. */
function movesText(moves: string[], from = 0) {
  return moves
    .map((m, i) => {
      const ply = from + i;
      if (ply % 2 === 0) return `${ply / 2 + 1}. ${m}`;
      return i === 0 ? `${Math.floor(ply / 2) + 1}... ${m}` : m;
    })
    .join(' ');
}

export function RepertoireScreen({ start = 'list' }: { start?: 'list' | 'learn' | 'build' }) {
  const [lines, setLines] = useState<RepLine[] | null>(null);
  const [color, setColor] = useState<Color>('w');
  const [view, setView] = useState<View>({ kind: start });

  const reload = useCallback(async () => setLines(await db.repertoire.toArray()), []);
  useEffect(() => {
    void reload();
  }, [reload]);

  if (!lines) return <div className="screen">Loading…</div>;

  if (view.kind === 'build')
    return (
      <BuildView
        color={color}
        lines={lines}
        base={view.base}
        onDone={async () => {
          await reload();
          setView({ kind: 'list' });
        }}
      />
    );
  if (view.kind === 'learn')
    return (
      <LearnView
        color={color}
        lines={lines}
        onSaved={reload}
        onExit={() => setView({ kind: 'list' })}
      />
    );
  if (view.kind === 'train')
    return (
      <TrainView
        color={color}
        lines={lines}
        first={view.line}
        onSaved={(l) => setLines((ls) => ls?.map((x) => (x.id === l.id ? l : x)) ?? ls)}
        onExit={() => setView({ kind: 'list' })}
      />
    );

  const mine = lines.filter((l) => l.color === color).sort((a, b) => a.moves.join(' ').localeCompare(b.moves.join(' ')));
  const now = Date.now();
  const due = dueLines(lines, now, color);
  const clash = conflicts(lines, color);

  const remove = async (l: RepLine) => {
    if (!window.confirm(`Remove the line "${l.name}" from your repertoire?`)) return;
    await db.repertoire.delete(l.id);
    await reload();
  };

  return (
    <div className="screen">
      <h2>Openings</h2>
      <div className="segmented" role="group" aria-label="Your side">
        {(['w', 'b'] as const).map((c) => (
          <button key={c} className={color === c ? 'primary' : ''} onClick={() => setColor(c)}>
            As {colorName(c)}
          </button>
        ))}
      </div>

      <ol className="paths">
        <li>
          <span className="path-no">1</span>
          <div>
            <strong>Learn an opening</strong>
            <p className="muted small">
              Pick a known opening and play through it move by move. The board only accepts the book move, and a gold arrow shows it the first time.
              Then play it again from memory.
            </p>
          </div>
          <button className="primary" onClick={() => setView({ kind: 'learn' })}>
            Learn
          </button>
        </li>
        <li>
          <span className="path-no">2</span>
          <div>
            <strong>Train your repertoire</strong>
            <p className="muted small">
              {mine.length
                ? `${mine.length} ${colorName(color)} line${mine.length > 1 ? 's' : ''} saved. The trainer plays the opponent; you play your prepared moves. Lines you miss come back sooner.`
                : `No ${colorName(color)} lines saved yet. Learn an opening or build a line, and it shows up here to train.`}
            </p>
          </div>
          <button disabled={!mine.length} onClick={() => setView({ kind: 'train', line: due[0] ?? null })}>
            {due.length ? `Train ${due.length} due` : 'Practice'}
          </button>
        </li>
        <li>
          <span className="path-no">3</span>
          <div>
            <strong>Build your own line</strong>
            <p className="muted small">Play both sides freely to write down your own preparation. The engine grades your moves and suggests replies.</p>
          </div>
          <button onClick={() => setView({ kind: 'build' })}>Build</button>
        </li>
      </ol>

      {clash.length > 0 && (
        <div className="card warn">
          <strong>Two different moves prepared in the same position</strong>
          {clash.map((c) => (
            <p key={c.key} className="small">
              You play {c.moves.join(' or ')} in{' '}
              {c.lineIds.map((id) => lines.find((l) => l.id === id)?.name ?? id).join(', ')}. The trainer accepts both, but a repertoire is easier to remember
              with one move per position.
            </p>
          ))}
        </div>
      )}

      {mine.length > 0 && <h3>Your {colorName(color)} lines</h3>}
      <ul className="list">
        {mine.map((l) => {
          const flagged = (l.checks ?? []).filter((c) => isError(c.verdict));
          return (
            <li key={l.id} className="card rep-line">
              <div className="row space">
                <strong>{l.name}</strong>
                <span className="muted small">{fmtDue(l.due - now)}</span>
              </div>
              <div className="small">{movesText(l.moves)}</div>
              {flagged.length > 0 && (
                <div className="small warn-text">
                  Engine flags {flagged.map((c) => `${moveLabel(c.ply, c.san)} (${VERDICT_LABEL[c.verdict].toLowerCase()}, engine: ${c.bestSan})`).join(', ')}
                </div>
              )}
              <div className="row">
                <button onClick={() => setView({ kind: 'train', line: l })}>Train</button>
                <button onClick={() => setView({ kind: 'build', base: l })}>Extend</button>
                <button onClick={() => void remove(l)}>Remove</button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---- Shared board ------------------------------------------------------------------------

export function MoveBoard({
  id,
  fen,
  orientation,
  canMove,
  onMove,
  arrows = [],
  highlight,
  ring,
}: {
  id: string;
  fen: string;
  orientation: Color;
  canMove: boolean;
  onMove: (from: string, to: string) => void;
  arrows?: { startSquare: string; endSquare: string; color: string }[];
  highlight?: string[];
  ring?: { square: string; id: number } | null;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => setSelected(null), [fen]);
  const stm = fen.split(' ')[1] as Color;
  const targets = useCallback(
    (sq: string) => {
      try {
        return new Chess(fen).moves({ square: sq as never, verbose: true }).map((m) => m.to as string);
      } catch {
        return [];
      }
    },
    [fen],
  );
  const squareStyles = useMemo(() => {
    const s: Record<string, CSSProperties> = {};
    for (const h of highlight ?? []) s[h] = HL.mark;
    if (selected) {
      s[selected] = HL.selected;
      for (const t of targets(selected)) s[t] = HL.target;
    }
    return s;
  }, [selected, targets, highlight]);
  return (
    <div className="board-wrap">
      <Chessboard
        options={{
          ...BOARD,
          id,
          position: fen,
          boardOrientation: orientation === 'w' ? 'white' : 'black',
          allowDragging: canMove,
          canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === stm,
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            if (!canMove || !targetSquare || !targets(sourceSquare).includes(targetSquare)) return false;
            onMove(sourceSquare, targetSquare);
            return true;
          },
          onSquareClick: ({ square, piece }) => {
            if (!canMove) return;
            if (selected && targets(selected).includes(square)) {
              onMove(selected, square);
              setSelected(null);
              return;
            }
            setSelected(piece && piece.pieceType[0] === stm ? square : null);
          },
          squareStyles,
        }}
      />
      <BoardArrows arrows={arrows} orientation={orientation === 'w' ? 'white' : 'black'} ring={ring} />
    </div>
  );
}

export const lastMoveSquares = (moves: string[]) => {
  if (!moves.length) return [];
  const r = replay(moves.slice(0, -1));
  if (!r.ok) return [];
  const m = tryMove(r.fens[r.fens.length - 1]!, moves[moves.length - 1]!);
  return m ? [m.from, m.to] : [];
};

export const sanArrow = (fen: string, san: string, color: string) => {
  const m = tryMove(fen, san);
  return m ? [{ startSquare: m.from, endSquare: m.to, color }] : [];
};

// ---- Build -------------------------------------------------------------------------------

function BuildView({ color, lines, base, onDone }: { color: Color; lines: RepLine[]; base?: RepLine; onDone: () => void }) {
  const deps = useCoachDeps();
  const { settings } = useSettings();
  const [moves, setMoves] = useState<string[]>(base?.moves ?? []);
  const [checks, setChecks] = useState<Record<number, MoveCheck>>(() => Object.fromEntries((base?.checks ?? []).map((c) => [c.ply, c])));
  const [suggest, setSuggest] = useState<{ fen: string; list: Suggestion[] } | null>(null);
  const [name, setName] = useState(base?.name ?? '');
  const [nameEdited, setNameEdited] = useState(!!base);
  const [msg, setMsg] = useState<string | null>(null);
  const [plans, setPlans] = useState<CoachResult<OpeningOutput> | null>(null);
  const [busy, setBusy] = useState(false);
  const token = useRef(0);

  const r = replay(moves);
  const fens = r.ok ? r.fens : [START_FEN];
  const fen = fens[fens.length - 1]!;
  const ply = moves.length;
  const playerTurn = isPlayerPly(color, ply);
  const opening = identifyOpening(moves);
  const autoName = opening ? opening.name : `${colorName(color)} line`;
  const shownName = nameEdited ? name : autoName;

  // Engine: check every player move we haven't checked, then suggest moves for the current position.
  useEffect(() => {
    const my = ++token.current;
    setSuggest(null);
    void (async () => {
      for (let i = 0; i < moves.length; i++) {
        if (!isPlayerPly(color, i) || checks[i]?.san === moves[i]) continue;
        const c = await checkMove(i, fens[i]!, moves[i]!);
        if (token.current !== my) return;
        if (c) setChecks((prev) => ({ ...prev, [i]: c }));
      }
      const list = await topMoves(fen, 3);
      if (token.current === my) setSuggest({ fen, list });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves.join(' '), color]);

  const play = (san: string) => {
    const m = tryMove(fen, san);
    if (!m) return;
    setMsg(null);
    setPlans(null);
    setMoves((ms) => [...ms, m.san]);
  };

  const onMove = (from: string, to: string) => {
    const m = tryMove(fen, { from, to, promotion: 'q' });
    if (m) play(m.san);
  };

  const undo = () => {
    setMsg(null);
    setMoves((ms) => ms.slice(0, -1));
  };

  const loadOpening = (idx: string) => {
    const o = OPENINGS[Number(idx)];
    if (!o) return;
    const rr = replay(o.moves);
    if (rr.ok) {
      setMsg(null);
      setMoves(rr.sans);
    }
  };

  const save = async () => {
    if (!r.ok || moves.length === 0) return;
    const others = lines.filter((l) => l.id !== base?.id);
    const place = placeLine(others, color, moves);
    if (place.kind === 'duplicate') {
      setMsg('This line is already in your repertoire.');
      return;
    }
    const checkList = Object.values(checks)
      .filter((c) => c.ply < moves.length && moves[c.ply] === c.san)
      .sort((a, b) => a.ply - b.ply);
    const now = Date.now();
    const replaced = place.kind === 'extends' ? others.find((l) => l.id === place.lineId) : base;
    const line: RepLine = replaced
      ? { ...replaced, name: shownName, moves, checks: checkList, due: Math.min(replaced.due, now) }
      : newLine(`rep_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`, color, shownName, moves, now, checkList);
    await db.transaction('rw', db.repertoire, async () => {
      if (base && replaced && base.id !== replaced.id) await db.repertoire.delete(base.id);
      await db.repertoire.put(line);
    });
    onDone();
  };

  const explain = async () => {
    if (!opening) return;
    setBusy(true);
    try {
      setPlans(await explainOpening(deps, { eco: opening.eco, name: opening.name, movesSan: opening.moves }));
    } finally {
      setBusy(false);
    }
  };

  const covered = !playerTurn ? coveredReplies(lines, color, fen) : [];
  const prepared = playerTurn ? [...(playerMoves(lines, color).get(fen.split(' ').slice(0, 4).join(' '))?.keys() ?? [])] : [];
  const lastCheck = checks[ply - 1];
  const flagged = Object.values(checks).filter((c) => c.ply < moves.length && moves[c.ply] === c.san && isError(c.verdict));

  return (
    <div className="screen">
      <div className="row space">
        <h2>{base ? 'Extend line' : `Build a ${colorName(color)} line`}</h2>
        <button onClick={onDone}>Cancel</button>
      </div>
      <p className="muted small">
        Play the moves for both sides, in the order you expect them. Your moves are graded by the engine; the chips below suggest the replies to prepare
        for. Save when the line is as long as you want to remember.
      </p>
      <div className="row">
        <select className="select grow" value="" onChange={(e) => loadOpening(e.target.value)} aria-label="Start from a named opening">
          <option value="">Start from a named opening…</option>
          {OPENINGS.map((o, i) => (
            <option key={`${o.eco}${o.name}${i}`} value={i}>
              {o.eco} {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="status-bar">
        <strong>{playerTurn ? 'Your move' : 'Opponent’s move'}: play it on the board</strong>
        <span className="muted">{opening ? `${opening.eco} ${opening.name}` : ''}</span>
      </div>
      <MoveBoard
        id="rep-build"
        fen={fen}
        orientation={color}
        canMove
        onMove={onMove}
        arrows={settings.showIdeas && suggest?.fen === fen ? ideaArrows(fen, suggest.list) : []}
        highlight={lastMoveSquares(moves)}
      />
      <div className="ideas-bar">
        <IdeasToggle note="Draw the engine's suggested moves (the chips below) as arrows on the board" />
      </div>

      <div className="movelist">{moves.length ? movesText(moves) : <span className="muted">Start position. Play the first move.</span>}</div>

      {lastCheck && lastCheck.ply === ply - 1 && (
        <div className="small">
          <span className={`badge v-${lastCheck.verdict}`}>{VERDICT_LABEL[lastCheck.verdict]}</span>{' '}
          {isError(lastCheck.verdict)
            ? `${lastCheck.san} loses about ${(lastCheck.cpLoss / 100).toFixed(1)} pawns. The engine prefers ${lastCheck.bestSan}.`
            : lastCheck.verdict === 'best'
              ? `${lastCheck.san} is the engine's choice.`
              : `${lastCheck.san} is a sound choice (engine: ${lastCheck.bestSan}).`}
        </div>
      )}

      <div className="card">
        <strong className="small">{playerTurn ? 'Engine’s top moves for you' : 'Replies to prepare for (engine’s top 3)'}</strong>
        {!suggest || suggest.fen !== fen ? (
          <p className="muted small">Engine is thinking…</p>
        ) : suggest.list.length === 0 ? (
          <p className="muted small">No legal moves.</p>
        ) : (
          <div className="row">
            {suggest.list.map((s) => (
              <button key={s.san} onClick={() => play(s.san)} className="chip">
                {s.san} <span className="muted">{(((playerTurn ? 1 : -1) * s.cp) / 100).toFixed(1)}</span>
                {covered.includes(s.san) && <span className="ok"> ✓</span>}
                {prepared.includes(s.san) && <span className="ok"> ✓</span>}
              </button>
            ))}
          </div>
        )}
        {!playerTurn && covered.length > 0 && <p className="note">✓ already in your repertoire: {covered.join(', ')}</p>}
        {playerTurn && prepared.length > 0 && <p className="note">✓ you already play {prepared.join(' / ')} here in another line</p>}
        <p className="note">Evals are from your side, in pawns.</p>
      </div>

      {flagged.length > 0 && (
        <p className="small warn-text">
          Engine flags {flagged.map((c) => `${moveLabel(c.ply, c.san)} (${VERDICT_LABEL[c.verdict].toLowerCase()})`).join(', ')}. You can still save the line.
        </p>
      )}

      <label className="small muted" htmlFor="rep-name">
        Line name
      </label>
      <input
        id="rep-name"
        className="input"
        value={shownName}
        onChange={(e) => {
          setNameEdited(true);
          setName(e.target.value);
        }}
      />
      {msg && <p className="warn-text small">{msg}</p>}
      <div className="row">
        <button onClick={undo} disabled={!moves.length}>
          Undo
        </button>
        <button onClick={() => void explain()} disabled={!opening || busy}>
          {busy ? 'Thinking…' : 'Plans'}
        </button>
        <button className="primary grow" onClick={() => void save()} disabled={!moves.length || !r.ok}>
          Save line
        </button>
      </div>
      <ThinkingCard active={busy} />
      {plans && <OpeningPlans r={plans} />}
    </div>
  );
}

function OpeningPlans({ r }: { r: CoachResult<OpeningOutput> }) {
  const v = r.value;
  return (
    <div className="card">
      <SpeakButton text={[v.summary, ...v.plans_white.map((p) => `White: ${p}`), ...v.plans_black.map((p) => `Black: ${p}`), ...v.typical_mistakes].join(' ')} />
      <p>{v.summary}</p>
      {v.plans_white.length > 0 && (
        <>
          <strong>White&apos;s plans</strong>
          <ul>{v.plans_white.map((p) => <li key={p}>{p}</li>)}</ul>
        </>
      )}
      {v.plans_black.length > 0 && (
        <>
          <strong>Black&apos;s plans</strong>
          <ul>{v.plans_black.map((p) => <li key={p}>{p}</li>)}</ul>
        </>
      )}
      {v.typical_mistakes.length > 0 && (
        <>
          <strong>Typical mistakes</strong>
          <ul>{v.typical_mistakes.map((p) => <li key={p}>{p}</li>)}</ul>
        </>
      )}
      <SourceNote r={r} />
    </div>
  );
}

// ---- Train -------------------------------------------------------------------------------

type TrainState = 'opponent' | 'yours' | 'retry' | 'done';

function TrainView({
  color,
  lines,
  first,
  onSaved,
  onExit,
}: {
  color: Color;
  lines: RepLine[];
  first: RepLine | null;
  onSaved: (l: RepLine) => void;
  onExit: () => void;
}) {
  const [line, setLine] = useState<RepLine | null>(first ?? dueLines(lines, Date.now(), color)[0] ?? null);
  const [ply, setPly] = useState(0);
  const [state, setState] = useState<TrainState>('opponent');
  const [mistakes, setMistakes] = useState(0);
  const [detours, setDetours] = useState(0);
  const [feedback, setFeedback] = useState<{ text: string; expected?: string } | null>(null);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [result, setResult] = useState<'good' | 'hard' | 'again' | null>(null);
  const [ring, setRing] = useState<{ square: string; id: number } | null>(null);
  const prepared = useMemo(() => playerMoves(lines, color), [lines, color]);
  const { settings } = useSettings();

  const r = line ? replay(line.moves) : null;
  const fens = r?.ok ? r.fens : [START_FEN];
  const fen = fens[ply] ?? START_FEN;
  const ideas = useIdeas(state === 'yours' || state === 'retry' ? fen : null, settings.showIdeas);

  const start = useCallback((l: RepLine | null) => {
    setLine(l);
    setPly(0);
    setMistakes(0);
    setDetours(0);
    setFeedback(null);
    setResult(null);
    setState('opponent');
  }, []);

  const finish = useCallback(
    async (l: RepLine, m: number, d: number) => {
      const g = gradeLine(m, d);
      setState('done');
      setResult(g);
      setDoneIds((ids) => [...ids, l.id]);
      const updated = schedule(l, g, Date.now());
      await db.repertoire.put(updated);
      onSaved(updated);
    },
    [onSaved],
  );

  // Advance: play the opponent's moves automatically, stop on the player's turn or at the end.
  useEffect(() => {
    if (!line || state !== 'opponent') return;
    if (ply >= line.moves.length) {
      void finish(line, mistakes, detours);
      return;
    }
    if (isPlayerPly(color, ply)) {
      setState('yours');
      return;
    }
    const t = window.setTimeout(() => setPly((p) => p + 1), ply === 0 ? 300 : 550);
    return () => window.clearTimeout(t);
  }, [line, ply, state, color, finish, mistakes, detours]);

  const onMove = (from: string, to: string) => {
    if (!line || (state !== 'yours' && state !== 'retry')) return;
    const m = tryMove(fen, { from, to, promotion: 'q' });
    if (!m) return;
    const answer = judgeTrainMove(line, ply, m.san, prepared);
    if (answer.kind === 'correct') {
      setRing((x) => ({ square: m.to, id: (x?.id ?? 0) + 1 }));
      setFeedback(state === 'retry' ? null : { text: `✓ ${m.san}` });
      setPly((p) => p + 1);
      setState('opponent');
      return;
    }
    if (state === 'retry') {
      setFeedback({ text: `Play ${answer.expected} (the arrow) to continue.`, expected: answer.expected });
      return;
    }
    if (answer.kind === 'other_line') {
      setDetours((d) => d + 1);
      setFeedback({ text: `${m.san} is your move in another line. This line continues differently. Try again.` });
      return;
    }
    setMistakes((x) => x + 1);
    setFeedback({ text: `Not your prep. You prepared ${answer.expected} here: play it to continue.`, expected: answer.expected });
    setState('retry');
  };

  const next = () => {
    const nextLine = dueLines(lines, Date.now(), color).find((l) => !doneIds.includes(l.id) && l.id !== line?.id) ?? null;
    start(nextLine);
  };

  if (!line) {
    return (
      <div className="screen">
        <h2>Repertoire training</h2>
        <div className="card">
          <strong>All {colorName(color)} lines are done for now.</strong>
          <p className="muted small">{doneIds.length ? `You trained ${doneIds.length} line(s). ` : ''}Lines come back on a schedule, sooner if you missed a move.</p>
        </div>
        <button onClick={onExit}>Back to repertoire</button>
      </div>
    );
  }

  const arrows = [
    ...(state === 'yours' || state === 'retry' ? ideaArrows(fen, ideas) : []),
    ...(feedback?.expected ? sanArrow(fen, feedback.expected, ARROW.best) : []),
  ];

  return (
    <div className="screen">
      <div className="row space">
        <h2>Training</h2>
        <button onClick={onExit}>Done</button>
      </div>
      <p className="muted small">{line.name}</p>
      <div className="status-bar">
        <strong>
          {state === 'done'
            ? 'Line complete'
            : state === 'opponent'
              ? 'Opponent is moving…'
              : `Your move as ${colorName(color)}`}
        </strong>
        <span className="muted">
          Move {Math.min(ply, line.moves.length)}/{line.moves.length}
        </span>
      </div>
      <MoveBoard
        id="rep-train"
        fen={fen}
        orientation={color}
        canMove={state === 'yours' || state === 'retry'}
        onMove={onMove}
        arrows={arrows}
        highlight={lastMoveSquares(line.moves.slice(0, ply))}
        ring={ring && ring.square === lastMoveSquares(line.moves.slice(0, ply))[1] ? ring : null}
      />
      <div className="movelist">{ply ? movesText(line.moves.slice(0, ply)) : <span className="muted">Start position</span>}</div>
      <div className="ideas-bar">
        <IdeasToggle note="Show the engine's top moves. Your prepared move may differ from the engine's." />
        {settings.showIdeas && (state === 'yours' || state === 'retry') && <IdeasLine list={ideas} />}
      </div>
      <div className="coach" hidden={!feedback && state !== 'done'}>
        {feedback && state !== 'done' && <p className={feedback.expected ? 'warn-text' : ''}>{feedback.text}</p>}
        {state === 'done' && (
          <div>
            {result === 'good' && <span className="badge v-best">Perfect</span>}
            {result === 'hard' && <span className="badge v-good">Done</span>}
            {result === 'again' && <span className="badge v-mistake">Needs work</span>}{' '}
            {result === 'again'
              ? `${mistakes} move${mistakes > 1 ? 's' : ''} missed. This line comes back in 10 minutes.`
              : result === 'hard'
                ? 'You found every move, after a detour into another line.'
                : 'Every move from memory.'}
            {(line.checks ?? []).some((c) => isError(c.verdict)) && (
              <p className="small warn-text">
                Note: the engine flags{' '}
                {(line.checks ?? [])
                  .filter((c) => isError(c.verdict))
                  .map((c) => `${moveLabel(c.ply, c.san)} (engine: ${c.bestSan})`)
                  .join(', ')}{' '}
                in this line.
              </p>
            )}
          </div>
        )}
        <div className="row">
          {state === 'done' && (
            <>
              <button onClick={() => start(line)}>Again</button>
              <button className="primary grow" onClick={next}>
                Next line
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- Learn -------------------------------------------------------------------------------

type LearnMode = 'guided' | 'recall';

function LearnView({ color, lines, onSaved, onExit }: { color: Color; lines: RepLine[]; onSaved: () => Promise<void>; onExit: () => void }) {
  const deps = useCoachDeps();
  const { settings } = useSettings();
  const [side, setSide] = useState<Color>(color);
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState<Opening | null>(null);
  /** Moves already known from the parent opening when going deeper into a variation. */
  const [startPly, setStartPly] = useState(0);
  const [ply, setPly] = useState(0);
  const [mode, setMode] = useState<LearnMode>('guided');
  const [misses, setMisses] = useState(0);
  const [missHere, setMissHere] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [plans, setPlans] = useState<CoachResult<OpeningOutput> | null>(null);
  const [busy, setBusy] = useState(false);
  const [ring, setRing] = useState<{ square: string; id: number } | null>(null);

  const r = opening ? replay(opening.moves) : null;
  const book = r?.ok ? r.sans : [];
  const fens = r?.ok ? r.fens : [START_FEN];
  const fen = fens[Math.min(ply, book.length)] ?? START_FEN;
  const done = !!opening && ply >= book.length;
  const yourTurn = !!opening && !done && isPlayerPly(side, ply);
  const expected = book[ply];

  const ideas = useIdeas(opening && !done ? fen : null, settings.showIdeas);

  const begin = (o: Opening, s: Color, from = 0, m: LearnMode = 'guided') => {
    setOpening(o);
    setSide(s);
    setStartPly(from);
    setPly(from);
    setMode(m);
    setMisses(0);
    setMissHere(0);
    setFeedback(null);
    setSaved(null);
    setPlans(null);
  };

  // The opponent's book moves play themselves.
  useEffect(() => {
    if (!opening || done || yourTurn) return;
    const t = window.setTimeout(() => setPly((p) => p + 1), ply === startPly ? 500 : 750);
    return () => window.clearTimeout(t);
  }, [opening, done, yourTurn, ply, startPly]);

  const onMove = (from: string, to: string) => {
    if (!yourTurn || !expected) return;
    const m = tryMove(fen, { from, to, promotion: 'q' });
    if (!m) return;
    if (m.san === expected) {
      setRing((x) => ({ square: m.to, id: (x?.id ?? 0) + 1 }));
      setFeedback(null);
      setMissHere(0);
      setPly((p) => p + 1);
      return;
    }
    if (mode === 'guided') {
      setFeedback(`${m.san} is not the book move. Play ${expected}, the gold arrow.`);
      return;
    }
    setMisses((x) => x + 1);
    setMissHere((x) => x + 1);
    setFeedback(missHere === 0 ? `Not ${m.san}. Think about what this opening wants and try again.` : `The book plays ${expected} here (gold arrow).`);
  };

  const showBook = yourTurn && expected && (mode === 'guided' || missHere >= 2);
  const arrows = [
    ...ideaArrows(fen, settings.showIdeas && opening && !done ? ideas : null),
    ...(showBook ? sanArrow(fen, expected!, ARROW.book) : []),
  ];

  const addToRepertoire = async () => {
    if (!opening) return;
    const place = placeLine(lines, side, book);
    if (place.kind === 'duplicate') {
      setSaved('Already in your repertoire.');
      return;
    }
    const now = Date.now();
    const replaced = place.kind === 'extends' ? lines.find((l) => l.id === place.lineId) : undefined;
    const line: RepLine = replaced
      ? { ...replaced, name: opening.name, moves: book, due: Math.min(replaced.due, now) }
      : newLine(`rep_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`, side, opening.name, book, now, []);
    await db.repertoire.put(line);
    await onSaved();
    setSaved(`Added to your ${colorName(side)} repertoire. It comes up in training.`);
  };

  const explain = async () => {
    if (!opening) return;
    setBusy(true);
    try {
      setPlans(await explainOpening(deps, { eco: opening.eco, name: opening.name, movesSan: book }));
    } finally {
      setBusy(false);
    }
  };

  // ---- Picker
  if (!opening) {
    const found = query.trim() ? searchOpenings(query) : mainOpenings(side);
    return (
      <div className="screen">
        <div className="row space">
          <h2>Learn an opening</h2>
          <button onClick={onExit}>Back</button>
        </div>
        <p className="muted small">
          Choose the side you want to play and an opening. You&apos;ll play your side&apos;s moves; the opponent&apos;s replies play themselves.
        </p>
        <div className="segmented" role="group" aria-label="You play">
          {(['w', 'b'] as const).map((c) => (
            <button key={c} className={side === c ? 'primary' : ''} onClick={() => setSide(c)}>
              I play {colorName(c)}
            </button>
          ))}
        </div>
        <input
          className="input"
          type="search"
          placeholder="Search all openings and variations (e.g. Najdorf, B20)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search openings"
        />
        {!query.trim() && <h3>{side === 'w' ? 'Openings for White' : 'Defences for Black'}</h3>}
        <ul className="list opening-pick">
          {found.map((o) => (
            <li key={`${o.eco}${o.name}${o.moves.length}`}>
              <button className="list-item" onClick={() => begin(o, side)}>
                <span>
                  <strong>{o.name}</strong> <span className="muted small">{o.eco}</span>
                </span>
                <span className="muted small">
                  {movesText(o.moves)} · {o.moves.length} moves
                </span>
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="muted">No opening matches “{query}”.</li>}
        </ul>
      </div>
    );
  }

  // ---- Walk-through
  const yourMoves = book.filter((_, i) => i >= startPly && isPlayerPly(side, i)).length;
  const yourDone = book.slice(0, ply).filter((_, i) => i >= startPly && isPlayerPly(side, i)).length;
  const deeper = done ? continuations(opening) : [];
  const natural = openingSide(opening);

  return (
    <div className="screen">
      <div className="row space">
        <h2>{opening.name}</h2>
        <button onClick={() => setOpening(null)}>Change</button>
      </div>
      <div className="status-bar">
        <strong>
          {done ? 'Opening complete' : mode === 'guided' ? 'Step 1 of 2 · Follow the arrows' : 'Step 2 of 2 · From memory'}
        </strong>
        <span className="muted">
          Your moves {yourDone}/{yourMoves}
        </span>
      </div>
      <MoveBoard
        id="learn"
        fen={fen}
        orientation={side}
        canMove={yourTurn}
        onMove={onMove}
        arrows={arrows}
        highlight={lastMoveSquares(book.slice(0, ply))}
        ring={ring && ring.square === lastMoveSquares(book.slice(0, ply))[1] ? ring : null}
      />

      <div className="learn-prompt" aria-live="polite">
        {!done && yourTurn && mode === 'guided' && (
          <p>
            <span className="learn-step">Your move</span> Play <strong className="san">{expected}</strong>: {describeSan(expected!)}.
          </p>
        )}
        {!done && yourTurn && mode === 'recall' && (
          <p>
            <span className="learn-step">Your move</span> What does the book play here? {missHere >= 2 ? 'Follow the gold arrow.' : ''}
          </p>
        )}
        {!done && !yourTurn && expected && (
          <p className="muted">
            <span className="learn-step">{colorName(side === 'w' ? 'b' : 'w')}</span> replies {expected}: {describeSan(expected)}…
          </p>
        )}
        {feedback && !done && <p className="warn-text small">{feedback}</p>}

        {done && mode === 'guided' && (
          <>
            <p>
              <span className="badge v-good">Walked through</span> That&apos;s the {opening.name}: {movesText(book)}. Now play your moves without the arrows.
            </p>
            <div className="row">
              <button className="primary grow" onClick={() => begin(opening, side, startPly, 'recall')}>
                Play it from memory
              </button>
              <button onClick={() => begin(opening, side, startPly, 'guided')}>Again with arrows</button>
            </div>
          </>
        )}
        {done && mode === 'recall' && (
          <>
            <p>
              {misses === 0 ? <span className="badge v-best">Learned</span> : <span className="badge v-inaccuracy">Almost</span>}{' '}
              {misses === 0
                ? `Every move from memory. Add it to your repertoire so it comes back for review.`
                : `${misses} wrong ${misses > 1 ? 'tries' : 'try'}. Play it once more, or add it to your repertoire to review it over the next days.`}
            </p>
            <div className="row">
              <button className="primary grow" onClick={() => void addToRepertoire()} disabled={!!saved}>
                Add to my repertoire
              </button>
              <button onClick={() => begin(opening, side, startPly, 'recall')}>Again</button>
            </div>
            {saved && <p className="ok small">{saved}</p>}
          </>
        )}
        {done && deeper.length > 0 && (
          <div className="deeper">
            <strong className="small">Go deeper: learn a variation</strong>
            <div className="row">
              {deeper.slice(0, 6).map((o) => (
                <button key={`${o.eco}${o.name}`} className="chip" onClick={() => begin(o, side, book.length)}>
                  {o.name.includes(':') ? o.name.split(':')[1]!.trim() : o.name} <span className="muted">{o.moves.slice(book.length).join(' ')}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {natural !== side && !done && ply === startPly && (
          <p className="note">This opening is usually chosen by {colorName(natural)}. Here you learn how to meet it as {colorName(side)}.</p>
        )}
      </div>

      <div className="movelist">{ply ? movesText(book.slice(0, ply)) : <span className="muted">Start position</span>}</div>

      <div className="ideas-bar">
        <IdeasToggle />
        {settings.showIdeas && !done && <IdeasLine list={ideas} />}
      </div>

      <div className="row">
        <button onClick={() => void explain()} disabled={busy}>
          {busy ? 'Thinking…' : 'Explain the plans'}
        </button>
      </div>
      <ThinkingCard active={busy} />
      {plans && <OpeningPlans r={plans} />}
    </div>
  );
}
