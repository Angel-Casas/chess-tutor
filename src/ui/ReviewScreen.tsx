import { useCallback, useEffect, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { ARROW, BOARD } from './theme';
import { db, type AnalysisRecord, type GameRecord } from '../db/db';
import { getEngine } from '../engine/engine';
import { reviewGame, pickKeyMoments } from '../coach/review';
import { VERDICT_LABEL } from '../coach/classify';
import { TAG_LABEL, type MoveAnalysis } from '../coach/types';
import { formatEval } from '../engine/uci';
import { explainMove, explainOpening, gameLessons, type CoachResult } from '../ai/coach';
import type { ExplainMoveOutput, LessonsOutput, OpeningOutput } from '../ai/prompts';
import { useCoachDeps, useSettings } from '../settings';
import { BoardArrows } from './BoardArrows';
import { IdeasLine, IdeasToggle, ideaArrows, useIdeas } from './Ideas';
import { Explanation } from './Explanation';
import { SourceNote } from './CoachPanel';
import { OPENINGS } from '../game/openings';
import { ImportCard } from './ImportCard';
import { SpeakButton } from './SpeakButton';
import { firstDeviation, moveLabel, type RepLine } from '../repertoire/repertoire';
import { ReplayView } from './ReplayView';
import { ReplayHub, TurningPointCard, starText, useReplayResults } from './ReplayEntry';
import { replayable } from '../replay/replay';
import { replayId } from '../replay/store';

export function ReviewScreen({ gameId, onSelect }: { gameId: string | null; onSelect: (id: string | null) => void }) {
  const [games, setGames] = useState<GameRecord[]>([]);
  const [analyzed, setAnalyzed] = useState<Set<string>>(new Set());
  // Open a game straight into a "Second chance" replay at this ply.
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const reload = useCallback(() => {
    void db.games.orderBy('createdAt').reverse().toArray().then(setGames);
    void db.analyses.toCollection().primaryKeys().then((k) => setAnalyzed(new Set(k as string[])));
  }, []);
  useEffect(() => {
    reload();
  }, [gameId, reload]);

  if (gameId)
    return (
      <GameReviewView
        gameId={gameId}
        replayAt={replayAt}
        onBack={() => {
          setReplayAt(null);
          onSelect(null);
        }}
      />
    );

  return (
    <div className="screen">
      <h2>Your games</h2>
      <ReplayHub
        onOpen={(id, ply) => {
          setReplayAt(ply);
          onSelect(id);
        }}
      />
      <ImportCard onChange={reload} />
      {games.length === 0 && <p className="muted">Finished games appear here. Play one or import some!</p>}
      <ul className="list">
        {games.map((g) => (
          <li key={g.id}>
            <button className="list-item" onClick={() => onSelect(g.id)}>
              <span>
                {new Date(g.createdAt).toLocaleDateString()} · {g.playerColor === 'w' ? 'White' : 'Black'} vs {g.engineLevel}
              </span>
              <span className="muted">
                {g.result} · {g.opening?.name ?? 'Unknown opening'} · {Math.ceil(g.sanMoves.length / 2)} moves
                {!analyzed.has(g.id) && ' · not analyzed yet'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GameReviewView({ gameId, replayAt, onBack }: { gameId: string; replayAt?: number | null; onBack: () => void }) {
  const deps = useCoachDeps();
  const [game, setGame] = useState<GameRecord | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisRecord | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [selected, setSelected] = useState<MoveAnalysis | null>(null);
  const { settings } = useSettings();
  const ideas = useIdeas(selected ? selected.fenBefore : null, settings.showIdeas);
  const [why, setWhy] = useState<CoachResult<ExplainMoveOutput> | null>(null);
  const [lessons, setLessons] = useState<CoachResult<LessonsOutput> | null>(null);
  const [opening, setOpening] = useState<CoachResult<OpeningOutput> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rep, setRep] = useState<RepLine[]>([]);
  const [replay, setReplay] = useState<MoveAnalysis | null>(null);
  const [openedAt, setOpenedAt] = useState(false); // the replay asked for by `replayAt` has been shown
  const replays = useReplayResults(gameId, replay);

  useEffect(() => {
    void (async () => {
      const [g, a, r] = await Promise.all([db.games.get(gameId), db.analyses.get(gameId), db.repertoire.toArray()]);
      setRep(r);
      setAnalysis(a ?? null);
      setGame(g ?? null);
    })();
  }, [gameId]);

  const run = useCallback(async () => {
    if (!game) return;
    setProgress('Starting engine…');
    const r = await reviewGame(getEngine(), { uciMoves: game.uciMoves }, game.playerColor, (d, t) => setProgress(`Analyzing ${d}/${t}…`));
    const rec: AnalysisRecord = {
      gameId: game.id,
      createdAt: Date.now(),
      moves: r.moves,
      accuracy: r.accuracy,
      keyMomentPlies: r.keyMoments.map((k) => k.ply),
    };
    await db.analyses.put(rec);
    setAnalysis(rec);
    setProgress(null);
  }, [game]);

  useEffect(() => {
    if (game && analysis === null && progress === null) void run();
    // run only once when the game loads without analysis
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game]);

  if (!game) return <div className="screen">Loading…</div>;

  // "Second chance": replay a turning point against the engine.
  const canReplay = analysis ? replayable(analysis.moves) : [];
  const replayMove = replay ?? (replayAt != null && !openedAt && analysis ? (canReplay.find((m) => m.ply === replayAt) ?? null) : null);
  if (analysis && replayMove) {
    const nextMove = canReplay.find((m) => m.ply > replayMove.ply) ?? null;
    return (
      <ReplayView
        key={replayMove.ply}
        game={game}
        analysis={analysis}
        start={replayMove}
        next={nextMove}
        onNext={() => setReplay(nextMove)}
        onExit={() => {
          setReplay(null);
          setOpenedAt(true);
        }}
      />
    );
  }

  const key = analysis ? pickKeyMoments(analysis.moves) : [];
  const counts = analysis
    ? analysis.moves.reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.verdict]: (acc[m.verdict] ?? 0) + 1 }), {})
    : {};

  const onLessons = async () => {
    setBusy('lessons');
    try {
      setLessons(
        await gameLessons(
          deps,
          { id: game.id, movesSan: game.sanMoves, playerColor: game.playerColor, opening: game.opening?.name ?? null, result: game.result },
          key,
        ),
      );
    } finally {
      setBusy(null);
    }
  };

  const onOpening = async () => {
    if (!game.opening) return;
    const o = OPENINGS.find((x) => x.eco === game.opening!.eco && x.name === game.opening!.name);
    setBusy('opening');
    try {
      setOpening(await explainOpening(deps, { eco: game.opening.eco, name: game.opening.name, movesSan: o?.moves ?? [] }));
    } finally {
      setBusy(null);
    }
  };

  const onWhy = async (m: MoveAnalysis) => {
    setBusy('why');
    try {
      setWhy(await explainMove(deps, m));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="screen">
      <div className="row space">
        <button onClick={onBack}>← Games</button>
        <button onClick={() => void run()} disabled={progress !== null}>
          Re-analyze
        </button>
      </div>
      <h2>
        {game.result} · {game.playerColor === 'w' ? 'White' : 'Black'} vs {game.engineLevel}
      </h2>
      {game.url && (
        <p className="small">
          <a href={game.url} target="_blank" rel="noreferrer">
            Open on {game.source === 'lichess' ? 'Lichess' : 'Chess.com'}
          </a>
        </p>
      )}
      {progress && <p className="muted">{progress}</p>}
      <RepertoireCheck game={game} lines={rep} />

      {game.opening && (
        <div className="card">
          <div>
            <strong>{game.opening.eco}</strong> {game.opening.name}
          </div>
          <button onClick={onOpening} disabled={busy !== null}>
            {busy === 'opening' ? 'Thinking…' : 'Explain this opening'}
          </button>
          {opening && (
            <div className="explanation">
              <SpeakButton
                text={[
                  opening.value.summary,
                  ...opening.value.plans_white.map((p) => `White: ${p}`),
                  ...opening.value.plans_black.map((p) => `Black: ${p}`),
                  ...opening.value.typical_mistakes,
                ].join(' ')}
              />
              <p>{opening.value.summary}</p>
              {opening.value.plans_white.length > 0 && (
                <>
                  <h4>White's plans</h4>
                  <ul>{opening.value.plans_white.map((p) => <li key={p}>{p}</li>)}</ul>
                </>
              )}
              {opening.value.plans_black.length > 0 && (
                <>
                  <h4>Black's plans</h4>
                  <ul>{opening.value.plans_black.map((p) => <li key={p}>{p}</li>)}</ul>
                </>
              )}
              {opening.value.typical_mistakes.length > 0 && (
                <>
                  <h4>Typical mistakes</h4>
                  <ul>{opening.value.typical_mistakes.map((p) => <li key={p}>{p}</li>)}</ul>
                </>
              )}
              <SourceNote r={opening} />
            </div>
          )}
        </div>
      )}

      {analysis && (
        <>
          <TurningPointCard gameId={game.id} moves={analysis.moves} color={game.playerColor} onReplay={setReplay} />
          <div className="card stats">
            <div>
              <div className="big">{analysis.accuracy}%</div>
              <div className="muted">accuracy</div>
            </div>
            {(['best', 'good', 'inaccuracy', 'mistake', 'blunder'] as const).map((v) => (
              <div key={v}>
                <div className={`big v-${v}`}>{counts[v] ?? 0}</div>
                <div className="muted">{VERDICT_LABEL[v]}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="row space">
              <h3>3 biggest lessons</h3>
              <button onClick={onLessons} disabled={busy !== null}>
                {busy === 'lessons' ? 'Thinking…' : lessons ? 'Refresh' : 'Get lessons'}
              </button>
            </div>
            {lessons && (
              <>
                <SpeakButton
                  text={[...lessons.value.lessons.map((l, i) => `Lesson ${i + 1}. ${l.title}. ${l.explanation}`), lessons.value.overall].join(' ')}
                />
                <ol>
                  {lessons.value.lessons.map((l, i) => (
                    <li key={i}>
                      <strong>{l.title}</strong>
                      <p>{l.explanation}</p>
                    </li>
                  ))}
                </ol>
                {lessons.value.overall && <p className="muted">{lessons.value.overall}</p>}
                <SourceNote r={lessons} />
              </>
            )}
          </div>

          <h3>Key moments</h3>
          {key.length === 0 && <p className="muted">No inaccuracies or worse. Nice game!</p>}
          <ul className="list">
            {key.map((m) => (
              <li key={m.ply}>
                <button
                  className={`list-item ${selected?.ply === m.ply ? 'active' : ''}`}
                  onClick={() => {
                    setSelected(m);
                    setWhy(null);
                  }}
                >
                  <span>
                    <span className={`badge v-${m.verdict}`}>{VERDICT_LABEL[m.verdict]}</span> {Math.floor(m.ply / 2) + 1}
                    {m.color === 'w' ? '.' : '...'} {m.san} <span className="muted">(best {m.bestSan})</span>
                  </span>
                  <span className="muted">
                    {formatEval(m.evalBeforeWhite)} → {formatEval(m.evalAfterWhite)}
                    {m.tags.length > 0 && ` · ${m.tags.map((t) => TAG_LABEL[t]).join(', ')}`}
                    {replays.has(replayId(game.id, m.ply)) && <span className="replay-badge"> · Rewritten {starText(replays.get(replayId(game.id, m.ply))!.stars)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {selected && (
            <div className="card">
              <div className="board-wrap small">
                <Chessboard
                  options={{
                    ...BOARD,
                    id: 'review',
                    position: selected.fenBefore,
                    boardOrientation: game.playerColor === 'w' ? 'white' : 'black',
                    allowDragging: false,
                  }}
                />
                <BoardArrows
                  orientation={game.playerColor === 'w' ? 'white' : 'black'}
                  arrows={[
                    // Engine ideas other than the best move (that one stays green).
                    ...ideaArrows(selected.fenBefore, ideas).filter((a) => a.startSquare + a.endSquare !== selected.bestUci.slice(0, 4)),
                    { startSquare: selected.uci.slice(0, 2), endSquare: selected.uci.slice(2, 4), color: ARROW.played },
                    { startSquare: selected.bestUci.slice(0, 2), endSquare: selected.bestUci.slice(2, 4), color: ARROW.best },
                  ]}
                />
              </div>
              <p className="muted">
                Red: your move {selected.san}. Green: engine best {selected.bestSan}.{settings.showIdeas ? ' Blue: other engine ideas.' : ''} Line:{' '}
                {selected.bestLineSan.join(' ')}
              </p>
              <div className="ideas-bar">
                <IdeasToggle />
                {settings.showIdeas && <IdeasLine list={ideas} />}
              </div>
              <div className="row">
                <button onClick={() => void onWhy(selected)} disabled={busy !== null}>
                  {busy === 'why' ? 'Thinking…' : 'Why?'}
                </button>
                {canReplay.some((m) => m.ply === selected.ply) && (
                  <button className="primary" onClick={() => setReplay(selected)}>
                    Replay from here
                  </button>
                )}
              </div>
              {why && (
                <>
                  <Explanation e={why.value} />
                  <SourceNote r={why} />
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Where this game left the player's opening repertoire (only shown once they have lines for that colour). */
function RepertoireCheck({ game, lines }: { game: GameRecord; lines: RepLine[] }) {
  if (!lines.some((l) => l.color === game.playerColor)) return null;
  const d = firstDeviation(game.sanMoves, game.playerColor, lines);
  let text: string;
  let warn = false;
  switch (d.kind) {
    case 'you':
      text = `You left your repertoire at ${moveLabel(d.ply, d.played)}. Your prepared move: ${d.expected.join(' / ')}.`;
      warn = true;
      break;
    case 'opponent':
      text = `Your opponent left your preparation with ${moveLabel(d.ply, d.played)}. You have lines for ${d.covered.join(', ')}. Worth adding a line for ${d.played} in Openings.`;
      break;
    case 'end_of_prep':
      text = `You followed your repertoire through move ${Math.ceil(d.ply / 2)}, to the end of your preparation.`;
      break;
    default:
      text = "This game didn't reach a position from your repertoire.";
  }
  return (
    <div className={`card small${warn ? ' warn' : ''}`}>
      <strong>Repertoire check:</strong> {text}
    </div>
  );
}
