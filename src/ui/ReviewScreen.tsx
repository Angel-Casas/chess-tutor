import { useCallback, useEffect, useState } from 'react';
import { db, type AnalysisRecord, type GameRecord } from '../db/db';
import { getEngine } from '../engine/engine';
import { reviewGame, pickKeyMoments } from '../coach/review';
import { VERDICT_LABEL } from '../coach/classify';
import type { MoveAnalysis } from '../coach/types';
import { explainMove, explainOpening, gameLessons, type CoachResult } from '../ai/coach';
import type { ExplainMoveOutput, LessonsOutput, OpeningOutput } from '../ai/prompts';
import { useCoachDeps } from '../settings';
import { KeyMoments } from './KeyMoments';
import { SourceNote } from './CoachPanel';
import { ThinkingCard } from './thinking/CoachFigure';
import { OPENINGS } from '../game/openings';
import { SpeakButton } from './SpeakButton';
import { firstDeviation, moveLabel, type RepLine } from '../repertoire/repertoire';
import { ReplayView } from './ReplayView';
import { TurningPointCard, useReplayResults } from './ReplayEntry';
import { replayable } from '../replay/replay';
import { replayId } from '../replay/store';

/** One game's review, opened from Progress. */
export function ReviewScreen({ gameId, onBack }: { gameId: string; onBack: () => void }) {
  const deps = useCoachDeps();
  const [game, setGame] = useState<GameRecord | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisRecord | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [whys, setWhys] = useState<Record<number, CoachResult<ExplainMoveOutput>>>({});
  const [explaining, setExplaining] = useState<number | null>(null);
  const [lessons, setLessons] = useState<CoachResult<LessonsOutput> | null>(null);
  const [opening, setOpening] = useState<CoachResult<OpeningOutput> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rep, setRep] = useState<RepLine[]>([]);
  const [replay, setReplay] = useState<MoveAnalysis | null>(null);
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
    setWhys({});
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
  if (analysis && replay) {
    const nextMove = canReplay.find((m) => m.ply > replay.ply) ?? null;
    return (
      <ReplayView
        key={replay.ply}
        game={game}
        analysis={analysis}
        start={replay}
        next={nextMove}
        onNext={() => setReplay(nextMove)}
        onExit={() => setReplay(null)}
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
    setExplaining(m.ply);
    try {
      const r = await explainMove(deps, m);
      setWhys((all) => ({ ...all, [m.ply]: r }));
    } finally {
      setExplaining(null);
      setBusy(null);
    }
  };

  return (
    <div className="screen review">
      <div className="row space">
        <button onClick={onBack}>← Progress</button>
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
          <ThinkingCard active={busy === 'opening'} />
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
            <ThinkingCard active={busy === 'lessons'} />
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

          <KeyMoments
            moments={key}
            side={game.playerColor}
            picked={picked}
            onPick={setPicked}
            whys={whys}
            thinking={explaining}
            busy={busy !== null}
            onWhy={(m) => void onWhy(m)}
            canReplay={(m) => canReplay.some((x) => x.ply === m.ply)}
            onReplay={setReplay}
            resultOf={(m) => replays.get(replayId(game.id, m.ply))}
          />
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
      text = `Your opponent left your preparation with ${moveLabel(d.ply, d.played)}. You have lines for ${d.covered.join(', ')}. Worth adding a line for ${d.played} under Learn, Openings.`;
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
