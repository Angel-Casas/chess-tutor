import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { ARROW, BOARD, HL } from './theme';
import { Chess } from 'chess.js';
import { db } from '../db/db';
import { syncPuzzles } from '../drills/sync';
import { duePuzzles, gradeFor, judgeAnswer, matches, schedule, kindOf, DAY, type Grade, type Puzzle, type PuzzleFilter, type PuzzleKind } from '../drills/srs';
import { IDEA_HINT, IDEA_LABEL, type IdeaKind } from '../drills/ideas';
import { TAG_LABEL, type WeaknessTag } from '../coach/types';
import { VERDICT_LABEL } from '../coach/classify';
import { getEngine } from '../engine/engine';
import { COACH_DEPTH } from '../coach/analyze';
import { scoreToCp, formatEval } from '../engine/uci';
import { tryMove } from '../game/chessUtil';
import { explainMove, hint, type CoachResult } from '../ai/coach';
import type { ExplainMoveOutput, HintOutput } from '../ai/prompts';
import { useCoachDeps, useSettings } from '../settings';
import { Explanation } from './Explanation';
import { SourceNote } from './CoachPanel';
import { ThinkingCard } from './thinking/ThinkingTiles';
import { SpeakButton } from './SpeakButton';
import { BoardArrows } from './BoardArrows';
import { IdeasLine, IdeasToggle, ideaArrows, useIdeas } from './Ideas';

type Phase = 'solving' | 'checking' | 'wrong' | 'solved' | 'revealed';
const MAX_ATTEMPTS = 2;

function fmtDue(ms: number) {
  if (ms <= 0) return 'now';
  if (ms < 60 * 60_000) return `in ${Math.ceil(ms / 60_000)} min`;
  if (ms < DAY) return `in ${Math.ceil(ms / (60 * 60_000))} h`;
  return `in ${Math.round(ms / DAY)} day(s)`;
}

const TITLE: Record<PuzzleKind, string> = { set: 'Set for your level', mistake: 'From your mistakes', idea: 'Moves people miss' };
const ABOUT: Record<PuzzleKind, string> = {
  set: 'One move wins in each position.',
  mistake: 'Positions where you went wrong in your own games.',
  idea: 'Positions from your games where the best move is one humans rarely find: a sacrifice, a quiet move, a retreat.',
};

export function DrillsScreen({ kind: mode, tag: firstTag }: { kind: PuzzleKind; tag: WeaknessTag | null }) {
  const deps = useCoachDeps();
  const [tag, setTag] = useState<WeaknessTag | null>(firstTag);
  const [idea, setIdea] = useState<IdeaKind | null>(null);
  const filter: PuzzleFilter = useMemo(
    () => (mode === 'mistake' ? { kind: mode, tag: tag ?? undefined } : mode === 'idea' ? { kind: mode, idea: idea ?? undefined } : { kind: mode }),
    [mode, tag, idea],
  );
  const [all, setAll] = useState<Puzzle[] | null>(null);
  const [current, setCurrent] = useState<Puzzle | null>(null);
  const [phase, setPhase] = useState<Phase>('solving');
  const [attempts, setAttempts] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [fen, setFen] = useState<string>('');
  const [lastTry, setLastTry] = useState<{ san: string; uci: string; cpLoss: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hintRes, setHintRes] = useState<CoachResult<HintOutput> | null>(null);
  const [why, setWhy] = useState<CoachResult<ExplainMoveOutput> | null>(null);
  const [busy, setBusy] = useState(false);
  const [solvedCount, setSolvedCount] = useState(0);

  const pick = useCallback(
    (list: Puzzle[], ahead = false) => {
      const now = Date.now();
      let next = duePuzzles(list, now, filter)[0] ?? null;
      if (!next && ahead) {
        next = [...list].filter((p) => matches(p, filter)).sort((a, b) => a.due - b.due)[0] ?? null;
      }
      setCurrent(next);
      setFen(next?.move.fenBefore ?? '');
      setPhase('solving');
      setAttempts(0);
      setUsedHint(false);
      setLastTry(null);
      setSelected(null);
      setHintRes(null);
      setWhy(null);
    },
    [filter],
  );

  const { settings } = useSettings();
  const skill = settings.playerSkill ?? 'regular';
  useEffect(() => {
    void syncPuzzles(skill).then((list) => {
      setAll(list);
      pick(list);
    });
  }, [pick, skill]);

  const grade = useCallback(
    async (g: Grade) => {
      if (!current) return;
      const updated = schedule(current, g, Date.now());
      await db.puzzles.put(updated);
      setAll((list) => (list ? list.map((p) => (p.id === updated.id ? updated : p)) : list));
    },
    [current],
  );

  const next = () => {
    if (all) pick(all);
  };

  const submit = async (from: string, to: string): Promise<boolean> => {
    if (!current || (phase !== 'solving' && phase !== 'wrong')) return false;
    const m = tryMove(current.move.fenBefore, { from, to, promotion: 'q' });
    if (!m) return false;
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    setSelected(null);
    setFen(m.after);
    setPhase('checking');
    let answerCp: number | null = null;
    if (uci !== current.move.bestUci) {
      if (m.san.endsWith('#')) answerCp = 9_999;
      else {
        const res = await getEngine().analyze(m.after, { depth: COACH_DEPTH });
        answerCp = res.lines[0] ? -scoreToCp(res.lines[0].score) : 0;
      }
    }
    const verdict = judgeAnswer(current, uci, answerCp);
    const tries = attempts + 1;
    setAttempts(tries);
    setLastTry({ san: m.san, uci, cpLoss: verdict.cpLoss });
    if (verdict.correct) {
      setPhase('solved');
      setSolvedCount((n) => n + 1);
      await grade(gradeFor(true, usedHint, tries));
    } else if (tries >= MAX_ATTEMPTS) {
      setFen(current.move.fenBefore);
      setPhase('revealed');
      await grade('again');
    } else {
      setPhase('wrong');
      setFen(current.move.fenBefore);
    }
    return true;
  };

  const reveal = async () => {
    if (!current) return;
    setFen(current.move.fenBefore);
    setPhase('revealed');
    await grade('again');
  };

  const onHint = async () => {
    if (!current) return;
    setUsedHint(true);
    if (kindOf(current) === 'idea' && current.ideas?.length) {
      // Engine-derived nudge: names the kind of idea, never the move.
      setHintRes({ value: { hint: current.ideas.map((k) => IDEA_HINT[k]).join(' '), themes: [] }, source: 'fallback', dropped: [], corrected: false });
      return;
    }
    setBusy(true);
    try {
      const m = current.move;
      setHintRes(
        await hint(deps, { fen: m.fenBefore, ply: m.ply, bestUci: m.bestUci, bestLineSan: m.bestLineSan, evalWhite: m.evalBeforeWhite, phase: m.phase }),
      );
    } finally {
      setBusy(false);
    }
  };

  const onWhy = async () => {
    if (!current) return;
    setBusy(true);
    try {
      setWhy(await explainMove(deps, current.move, kindOf(current) === 'idea' ? current.ideas?.map((k) => IDEA_LABEL[k]) : undefined));
    } finally {
      setBusy(false);
    }
  };

  const canMove = phase === 'solving' || phase === 'wrong';
  const sideToMove = current?.move.color ?? 'w';
  const legalTargets = useCallback(
    (sq: string) => {
      if (!current) return [];
      try {
        return new Chess(current.move.fenBefore).moves({ square: sq as never, verbose: true }).map((m) => m.to as string);
      } catch {
        return [];
      }
    },
    [current],
  );

  const onSquareClick = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (!canMove) return;
    if (selected && legalTargets(selected).includes(square)) {
      void submit(selected, square);
      return;
    }
    setSelected(piece && piece.pieceType[0] === sideToMove ? square : null);
  };

  const squareStyles = useMemo(() => {
    const s: Record<string, CSSProperties> = {};
    if (selected) {
      s[selected] = HL.selected;
      for (const t of legalTargets(selected)) s[t] = HL.target;
    }
    return s;
  }, [selected, legalTargets]);

  // Ideas: the engine's top moves for the puzzle position. Seeing them while solving counts as a hint.
  const ideas = useIdeas(current ? current.move.fenBefore : null, settings.showIdeas);
  useEffect(() => {
    if (settings.showIdeas && current && (phase === 'solving' || phase === 'wrong')) setUsedHint(true);
  }, [settings.showIdeas, current, phase]);

  const arrows = useMemo(() => {
    const extra = current && fen === current.move.fenBefore ? ideaArrows(fen, ideas) : [];
    if (!current || (phase !== 'solved' && phase !== 'revealed')) return extra;
    const b = current.move.bestUci;
    const out = [{ startSquare: b.slice(0, 2), endSquare: b.slice(2, 4), color: ARROW.best }];
    if (phase === 'revealed' && current.move.uci !== b) {
      const u = current.move.uci;
      out.push({ startSquare: u.slice(0, 2), endSquare: u.slice(2, 4), color: ARROW.played });
    }
    return [...extra.filter((a) => a.startSquare + a.endSquare !== b.slice(0, 4)), ...out];
  }, [current, phase, fen, ideas]);

  if (!all) return <div className="screen">Loading…</div>;

  const now = Date.now();
  const scoped = all.filter((p) => matches(p, filter));
  const dueCount = duePuzzles(all, now, filter).length;
  const ideasPresent = [...new Set(all.flatMap((p) => p.ideas ?? []))];
  const nextDue = scoped.length ? Math.min(...scoped.map((p) => p.due)) : null;
  const tagsPresent = [...new Set(all.filter((p) => kindOf(p) === 'mistake').flatMap((p) => p.tags))];

  return (
    <div className="screen">
      <div className="row space">
        <h2>{TITLE[mode]}</h2>
        {mode === 'mistake' ? (
          <select className="select" value={tag ?? ''} onChange={(e) => setTag((e.target.value || null) as WeaknessTag | null)}>
            <option value="">All types</option>
            {tagsPresent.map((t) => (
              <option key={t} value={t}>
                {TAG_LABEL[t]}
              </option>
            ))}
          </select>
        ) : mode === 'idea' ? (
          <select className="select" value={idea ?? ''} onChange={(e) => setIdea((e.target.value || null) as IdeaKind | null)}>
            <option value="">All ideas</option>
            {ideasPresent.map((k) => (
              <option key={k} value={k}>
                {IDEA_LABEL[k]}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <p className="muted small">
        {ABOUT[mode]} {dueCount} due now · {scoped.length} total
        {solvedCount > 0 && ` · ${solvedCount} solved this session`}
      </p>

      {scoped.length === 0 && (
        <p>
          {mode !== 'idea'
            ? 'No puzzles yet. Every mistake or blunder in a finished game becomes a puzzle here.'
            : 'No engine ideas yet. Play or import more games: positions where the engine found a hidden move you missed show up here.'}
        </p>
      )}

      {!current && scoped.length > 0 && (
        <div className="card">
          <strong>All caught up.</strong>
          <p className="muted">{nextDue !== null ? `Next puzzle due ${fmtDue(nextDue - now)}.` : 'No puzzles for this filter.'}</p>
          {scoped.length > 0 && <button onClick={() => pick(all, true)}>Practice ahead</button>}
        </div>
      )}

      {current && (
        <>
          <div className="status-bar">
            <strong>
              {sideToMove === 'w' ? 'White' : 'Black'} to move: {kindOf(current) === 'idea' ? "find the engine's idea" : 'find the best move'}
            </strong>
            <span className="muted">
              {kindOf(current) === 'idea' ? 'Most people miss this one' : current.tags.map((t) => TAG_LABEL[t]).join(', ')}
            </span>
          </div>
          <div className="board-wrap">
            <Chessboard
              options={{
                ...BOARD,
                id: 'drill',
                position: fen,
                boardOrientation: sideToMove === 'w' ? 'white' : 'black',
                allowDragging: canMove,
                canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === sideToMove,
                onPieceDrop: ({ sourceSquare, targetSquare }) => {
                  if (!targetSquare || !canMove) return false;
                  if (!legalTargets(sourceSquare).includes(targetSquare)) return false;
                  void submit(sourceSquare, targetSquare);
                  return true;
                },
                onSquareClick,
                squareStyles,
              }}
            />
            <BoardArrows arrows={arrows} orientation={sideToMove === 'w' ? 'white' : 'black'} />
          </div>

          <div className="ideas-bar">
            <IdeasToggle note="Show the engine's top moves. While you are solving, this counts as using a hint." />
            {settings.showIdeas && <IdeasLine list={ideas} />}
          </div>

          <div className="coach">
            {phase === 'solving' && <span className="muted">Take your time. Check every capture, check and threat.</span>}
            {phase === 'checking' && <span className="muted">Engine is checking your move…</span>}
            {phase === 'wrong' && lastTry && (
              <span>
                <span className="badge v-mistake">Not quite</span> {lastTry.san} loses about {(lastTry.cpLoss / 100).toFixed(1)} pawns. One more try.
              </span>
            )}
            {phase === 'solved' && lastTry && (
              <div>
                <span className="badge v-best">Correct</span>{' '}
                {lastTry.uci === current.move.bestUci ? `${lastTry.san} is the engine's move.` : `${lastTry.san} works too (engine's top move: ${current.move.bestSan}).`}
                {current.ideas?.length ? <IdeaTags kinds={current.ideas} /> : null}
                <p className="muted">
                  {mode !== 'set' &&
                    `In the game you played ${current.move.san} (${VERDICT_LABEL[current.move.verdict].toLowerCase()}, ${formatEval(current.move.evalBeforeWhite)} → ${formatEval(current.move.evalAfterWhite)}). `}
                  Line: {current.move.bestLineSan.join(' ')}
                </p>
              </div>
            )}
            {phase === 'revealed' && (
              <div>
                {current.ideas?.length ? <IdeaTags kinds={current.ideas} /> : null}
                <span className="badge v-blunder">Solution</span> {current.move.bestSan} (green).{mode !== 'set' && ` In the game you played ${current.move.san} (red).`}
                <p className="muted">Line: {current.move.bestLineSan.join(' ')}. This puzzle comes back in 10 minutes.</p>
              </div>
            )}

            <div className="row">
              {canMove && (
                <>
                  <button onClick={onHint} disabled={busy || usedHint}>
                    Hint
                  </button>
                  <button onClick={() => void reveal()} disabled={busy}>
                    Show solution
                  </button>
                </>
              )}
              {(phase === 'solved' || phase === 'revealed') && (
                <>
                  <button onClick={onWhy} disabled={busy}>
                    {busy ? 'Thinking…' : 'Why?'}
                  </button>
                  <button className="primary" onClick={next}>
                    Next puzzle
                  </button>
                </>
              )}
            </div>
            <ThinkingCard active={busy} />
            {hintRes && (
              <div className="card">
                <SpeakButton text={`Hint: ${hintRes.value.hint}`} />
                <strong>Hint:</strong> {hintRes.value.hint}
                <SourceNote r={hintRes} />
              </div>
            )}
            {why && (
              <div className="card">
                <Explanation e={why.value} />
                <SourceNote r={why} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function IdeaTags({ kinds }: { kinds: IdeaKind[] }) {
  return (
    <div className="tags">
      {kinds.map((k) => (
        <span key={k} className="tag">
          Engine idea: {IDEA_LABEL[k]}
        </span>
      ))}
    </div>
  );
}
