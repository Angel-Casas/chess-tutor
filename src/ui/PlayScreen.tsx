import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import type { Color } from 'chess.js';
import { BOARD, HL, PieceIcon } from './theme';
import { useGame } from '../game/useGame';
import { OPPONENTS, opponentById, ratingText } from '../opponents/opponents';
import { useCoachDeps, useSettings, useSpeak, type Settings } from '../settings';
import { VoiceBar } from './VoiceBar';
import { engineMoveSpeech, verdictSpeech } from '../voice/speech';
import { repeatLast, stopSpeaking } from '../voice/voice';
import type { VoiceCommand } from '../voice/listen';
import { getEngine } from '../engine/engine';
import { COACH_DEPTH, toWhite } from '../coach/analyze';
import { VERDICT_LABEL } from '../coach/classify';
import { buildLesson, explanationSteps, paginate, shouldStop, type LessonStep } from '../coach/lesson';
import type { MoveAnalysis } from '../coach/types';
import { scoreToCp } from '../engine/uci';
import { pvToSan, detectPhase } from '../game/chessUtil';
import { explainMove, hint, type HintContext } from '../ai/coach';
import { identifyOpening } from '../game/openings';
import { BoardArrows } from './BoardArrows';
import { ideaArrows, useIdeas } from './Ideas';
import { CoachStop, useLessonBoard } from './CoachStop';
import { ScreenHead } from './ScreenHead';
import { Icon } from './icons';
import { useDark } from '../appearance';
import { CoachFigure, useLasting, type TileLender } from './thinking/CoachFigure';
import { TileMarks } from './thinking/TileMarks';

interface Lesson {
  analysis: MoveAnalysis;
  steps: LessonStep[];
  index: number;
  explained: boolean;
  note?: string | null;
}

interface Props {
  onReview: (gameId: string) => void;
  onSettings: () => void;
  /** Tells the shell to hide the tabs while a game is on screen. */
  onPlaying: (playing: boolean) => void;
}

export function PlayScreen({ onReview, onSettings, onPlaying }: Props) {
  const { settings, update } = useSettings();
  const deps = useCoachDeps();
  const skill = settings.playerSkill ?? 'regular';
  const stopOn = useCallback((a: MoveAnalysis) => settings.coachStops && shouldStop(a, skill), [settings.coachStops, skill]);
  const pick = opponentById(settings.opponentId);
  const game = useGame(pick, stopOn);
  const { state } = game;
  /** Counts the games started here, so the coach greets each one as another piece. */
  const [round, setRound] = useState(0);
  const [inGame, setInGame] = useState(false);
  const [orientation, setOrientation] = useState<Color>('w');
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [resigning, setResigning] = useState(false);
  const [panel, setPanel] = useState<'moves' | null>(null);
  const [hints, setHints] = useState<{ fen: string; pages: string[]; index: number } | null>(null);
  const [asking, setAsking] = useState<'hint' | 'why' | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const speak = useSpeak();

  useEffect(() => onPlaying(inGame), [inGame, onPlaying]);

  const open = state.history.length > 0 && state.status === 'playing';
  const myTurn = state.status === 'playing' && !state.stopped && !state.engineThinking && !state.coachThinking && game.chess.current.turn() === state.playerColor;

  // ---- The coach's lesson ---------------------------------------------------------------
  const openLesson = useCallback((a: MoveAnalysis) => {
    setMenu(false);
    setPanel(null);
    setLesson({ analysis: a, steps: buildLesson(a), index: 0, explained: false });
  }, []);
  useEffect(() => {
    if (state.stopped && state.lastAnalysis) openLesson(state.lastAnalysis);
  }, [state.stopped, state.lastAnalysis, openLesson]);
  const step = lesson ? lesson.steps[lesson.index]! : null;
  const lessonBoard = useLessonBoard(step);
  const coachTiles = useRef<TileLender>(null);
  const marks = step && lessonBoard && asking !== 'why' ? lessonBoard.lit.map((i) => step.links![i]!) : [];
  const framed = useMemo(() => new Set(step?.links?.map((l) => l.square)), [step]);

  const spokenStep = useRef<LessonStep | null>(null);
  useEffect(() => {
    if (!step || step === spokenStep.current) return;
    spokenStep.current = step;
    if (settings.speakMoves) speak(step.say ?? step.text);
  }, [step, settings.speakMoves, speak]);

  const leaveLesson = () => {
    setLesson(null);
    if (state.stopped) game.resume();
  };
  const takeBack = () => {
    stopSpeaking();
    setLesson(null);
    setHints(null);
    setSelected(null);
    game.undo();
  };
  const onWhy = async (l: Lesson) => {
    setAsking('why');
    try {
      const r = await explainMove(deps, l.analysis);
      const note = r.source === 'fallback' ? (deps.aiReady ? 'The AI coach can’t be reached right now.' : 'Add an AI key in Settings for explanations in words.') : null;
      const extra = r.source === 'fallback' ? [] : explanationSteps(l.analysis, r.value);
      setLesson((cur) => (cur?.analysis === l.analysis ? { ...cur, steps: [...cur.steps, ...extra], index: extra.length ? cur.steps.length : cur.index, explained: true, note } : cur));
    } finally {
      setAsking(null);
    }
  };

  // ---- Moves ----------------------------------------------------------------------------
  const tryMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const ok = game.playerMove(from, to, promotion);
      setSelected(null);
      if (ok) {
        setHints(null);
        setMenu(false);
        setLesson(null);
      }
      return ok;
    },
    [game],
  );

  const onSquareClick = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (lesson) {
      const i = step?.links?.findIndex((l) => l.square === square) ?? -1;
      if (i >= 0 && asking !== 'why') lessonBoard?.focus(i);
      return;
    }
    if (!myTurn) return;
    if (selected && game.legalTargets(selected).includes(square)) {
      tryMove(selected, square);
      return;
    }
    setSelected(piece && piece.pieceType[0] === state.playerColor ? square : null);
  };

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};
    const last = state.history[state.history.length - 1];
    if (last) {
      styles[last.from] = HL.last;
      styles[last.to] = HL.lastTo;
    }
    if (selected) {
      styles[selected] = HL.selected;
      for (const t of game.legalTargets(selected)) styles[t] = HL.target;
    }
    return styles;
  }, [state.history, selected, game]);

  const getHintContext = useCallback(async (): Promise<HintContext | null> => {
    if (!myTurn) return null;
    const fen = state.fen;
    const res = game.beforeAnalysis(fen) ?? (await getEngine().analyze(fen, { depth: COACH_DEPTH, multipv: 3 }));
    const best = res.lines[0];
    if (!best?.pv[0]) return null;
    const stm = (fen.split(' ')[1] ?? 'w') as Color;
    return {
      fen,
      ply: state.history.length,
      bestUci: best.pv[0],
      bestLineSan: pvToSan(fen, best.pv, 6),
      evalWhite: toWhite(scoreToCp(best.score), stm),
      phase: detectPhase(fen, state.history.length),
    };
  }, [game, myTurn, state.fen, state.history.length]);

  const onHint = async (aloud = settings.speakMoves) => {
    setAsking('hint');
    setPanel(null);
    try {
      const ctx = await getHintContext();
      if (!ctx) {
        if (aloud) speak('Hints are for your turn.');
        return;
      }
      const r = await hint(deps, ctx);
      setHints({ fen: ctx.fen, pages: paginate(r.value.hint, 130), index: 0 });
      if (aloud) speak(`Hint: ${r.value.hint}`);
    } finally {
      setAsking(null);
    }
  };

  const sharePgn = () => {
    setMenu(false);
    const pgn = game.pgn();
    const file = new File([pgn], `chess-tutor-${new Date().toISOString().slice(0, 10)}.pgn`, { type: 'application/x-chess-pgn' });
    if (navigator.canShare?.({ files: [file] })) {
      void navigator.share({ files: [file] }).catch(() => undefined);
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    void navigator.clipboard?.writeText(pgn).catch(() => undefined);
  };

  const start = (id = pick.id, side: Settings['side'] = settings.side) => {
    const color: Color = side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : side;
    setLesson(null);
    setHints(null);
    setSelected(null);
    setPanel(null);
    setMenu(false);
    setOrientation(color);
    game.newGame(color, opponentById(id));
    setRound((r) => r + 1);
    setInGame(true);
  };

  // ---- Voice coaching -------------------------------------------------------------------
  // Announce the engine's verdict on each of your moves, then the opponent's reply (queued in order).
  const spokenAnalysis = useRef(state.lastAnalysis);
  useEffect(() => {
    const a = state.lastAnalysis;
    if (a === spokenAnalysis.current) return;
    spokenAnalysis.current = a;
    // When the game stops, the lesson speaks for itself.
    if (settings.speakMoves && a && !stopOn(a)) speak(verdictSpeech(a), true);
  }, [state.lastAnalysis, settings.speakMoves, speak, stopOn]);

  const spokenPlies = useRef(state.history.length);
  useEffect(() => {
    const n = state.history.length;
    const prev = spokenPlies.current;
    spokenPlies.current = n;
    if (!settings.speakMoves || n !== prev + 1) return;
    const last = state.history[n - 1]!;
    if (last.color !== state.playerColor) speak(engineMoveSpeech(last.san), true);
  }, [state.history, state.playerColor, settings.speakMoves, speak]);

  const spokenResult = useRef(state.resultText);
  useEffect(() => {
    if (state.resultText === spokenResult.current) return;
    spokenResult.current = state.resultText;
    if (settings.speakMoves && state.status === 'over' && state.resultText) speak(state.resultText, true);
  }, [state.resultText, state.status, settings.speakMoves, speak]);

  useEffect(() => () => stopSpeaking(), []);

  const onVoiceCommand = (c: VoiceCommand) => {
    if (c === 'hint') void onHint(true);
    else if (c === 'why') {
      if (state.lastAnalysis) openLesson(state.lastAnalysis);
      else speak('Make a move first, then ask why.');
    } else if (c === 'undo') {
      takeBack();
      speak('Move taken back.');
    } else if (c === 'flip') setOrientation((o) => (o === 'w' ? 'b' : 'w'));
    else repeatLast({ rate: settings.voiceRate, voiceName: settings.voiceName });
  };

  const opening = useMemo(() => identifyOpening(state.history.map((m) => m.san)), [state.history]);
  const ideas = useIdeas(myTurn && inGame ? state.fen : null, settings.showIdeas);
  const arrows = useMemo(() => ideaArrows(state.fen, ideas), [state.fen, ideas]);

  const dark = useDark();

  // ---- Waiting ------------------------------------------------------------------------------
  // The coach is always there; it only goes to work when there is nothing to read beside it.
  const lastSlip = state.lastAnalysis && state.lastAnalysis.verdict !== 'best' && state.lastAnalysis.verdict !== 'good';
  const opponentWait = useLasting(state.status === 'playing' && !state.stopped && (state.engineThinking || state.coachThinking), 500);
  const waiting = panel === 'moves' || lesson ? null : asking === 'hint' ? 'The coach is thinking…' : opponentWait && !lastSlip ? (state.engineThinking ? `${state.opponent.name} is thinking…` : 'The coach is checking your move…') : null;

  // ---- Choosing an opponent ---------------------------------------------------------------
  if (!inGame) {
    return (
      <div className="screen">
        <ScreenHead title="Play" onSettings={onSettings} />
        {open && (
          <button className="resume" onClick={() => setInGame(true)}>
            <PieceIcon color="b" type={state.opponent.piece} />
            <span className="grow">
              <strong>Back to your game</strong>
              <span className="muted">
                {state.opponent.name}, move {Math.floor(state.history.length / 2) + 1}
              </span>
            </span>
            <Icon name="next" />
          </button>
        )}
        <div className="opponent-hero">
          <PieceIcon color="b" type={pick.piece} />
          <div>
            <h3>{pick.name}</h3>
            <span className="rating">{ratingText(pick)}</span>
            <p>{pick.line}</p>
          </div>
          <button onClick={() => start()}>{open ? `New game against ${pick.name}` : `Play ${pick.name}`}</button>
        </div>
        <div className="segmented" role="group" aria-label="Your colour">
          {(
            [
              ['w', 'White'],
              ['b', 'Black'],
              ['random', 'Random'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={settings.side === id ? 'primary' : ''} aria-pressed={settings.side === id} onClick={() => void update({ side: id })}>
              {label}
            </button>
          ))}
        </div>
        <ul className="pick-list opponents">
          {OPPONENTS.map((o) => (
            <li key={o.id}>
              <button
                aria-pressed={o.id === pick.id}
                onClick={() => {
                  void update({ opponentId: o.id });
                  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
                }}
              >
                <PieceIcon color="b" type={o.piece} />
                <span className="grow">
                  <strong>{o.name}</strong>
                  <span className="muted">{o.line}</span>
                </span>
                <span className="rating">{ratingText(o)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="note">Ratings are estimates from test games between computers. Go one step up or down if a game feels wrong.</p>
      </div>
    );
  }

  // ---- The game ---------------------------------------------------------------------------
  const last = state.lastAnalysis;
  const hintPage = hints && hints.fen === state.fen ? hints : null;
  const over = state.status === 'over';
  const turnText = state.stopped ? 'Paused' : lesson ? 'Coach’s board' : over ? 'Finished' : state.engineThinking ? 'Thinking…' : state.coachThinking ? 'One moment…' : 'Your move';

  return (
    <div className={`game${lesson ? ' stopped' : ''}`}>
      <div className="game-top">
        <button className="icon-btn" aria-label="Leave the board" onClick={() => setInGame(false)}>
          <Icon name="back" />
        </button>
        <strong>{state.opponent.name}</strong>
        <span className="muted">{ratingText(state.opponent)}</span>
        <span className="turn" aria-live="polite">
          {turnText}
        </span>
      </div>
      <div className="board-wrap">
        <Chessboard
          options={{
            ...BOARD,
            id: 'play',
            position: lessonBoard?.fen ?? state.fen,
            boardOrientation: orientation === 'w' ? 'white' : 'black',
            onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare && !lesson ? tryMove(sourceSquare, targetSquare) : false),
            canDragPiece: ({ piece }) => myTurn && !lesson && piece.pieceType[0] === state.playerColor,
            onSquareClick,
            squareStyles: lessonBoard?.squares ?? squareStyles,
            animationDurationInMs: lesson ? 300 : 150,
          }}
        />
        <BoardArrows arrows={lessonBoard?.arrows ?? arrows} orientation={orientation === 'w' ? 'white' : 'black'} />
      </div>

      <div className="game-side">
        <CoachFigure thinking={waiting !== null || (lesson !== null && asking === 'why')} place={lesson ? 'lesson' : 'game'} round={round} lender={coachTiles} />
        {lesson ? (
          <CoachStop
            steps={lesson.steps}
            index={lesson.index}
            lit={lessonBoard?.lit ?? []}
            onFocus={(i) => lessonBoard?.focus(i)}
            onIndex={(index) => setLesson({ ...lesson, index })}
            onWhy={lesson.explained ? null : () => void onWhy(lesson)}
            asking={asking === 'why'}
            note={lesson.index === lesson.steps.length - 1 ? lesson.note : null}
            onTakeBack={takeBack}
            onLeave={leaveLesson}
            leaveLabel={state.stopped ? 'Play on' : 'Back to game'}
          />
        ) : (
          <>
            <div className="quiet">
              {waiting ? (
                <p className="opening-line waiting" role="status">
                  {waiting}
                </p>
              ) : panel === 'moves' ? (
                <div className="movelist">
                  {state.history.length === 0 && <span className="muted">No moves yet.</span>}
                  {state.history.map((m, i) => (
                    <span key={i} className={state.analyses[i] ? `mv v-${state.analyses[i]!.verdict}` : 'mv'}>
                      {i % 2 === 0 && <span className="num">{i / 2 + 1}.</span>}
                      {m.san}
                    </span>
                  ))}
                </div>
              ) : over ? (
                <div className="game-over">
                  <h3>{state.resultText}</h3>
                  <div className="row">
                    {state.savedGameId && (
                      <button className="primary" onClick={() => onReview(state.savedGameId!)}>
                        Review the game
                      </button>
                    )}
                    <button onClick={() => start(state.opponent.id)}>Play again</button>
                  </div>
                </div>
              ) : hintPage ? (
                <button className="hint-line" onClick={() => setHints(hintPage.index + 1 < hintPage.pages.length ? { ...hintPage, index: hintPage.index + 1 } : null)}>
                  <span>{hintPage.pages[hintPage.index]}</span>
                  {hintPage.index + 1 < hintPage.pages.length && <Icon name="next" />}
                </button>
              ) : last && last.verdict !== 'best' && last.verdict !== 'good' ? (
                <button className="last-verdict" onClick={() => openLesson(last)}>
                  <span className={`badge v-${last.verdict}`}>{VERDICT_LABEL[last.verdict]}</span>
                  <span className="coach-move">{last.san}</span>
                  <span className="show">
                    Show me <Icon name="next" size={18} />
                  </span>
                </button>
              ) : (
                <p className="opening-line">{opening ? opening.name : 'The coach speaks up when something goes wrong.'}</p>
              )}
              {settings.voiceInput && !over && panel !== 'moves' && <VoiceBar fen={state.fen} canMove={myTurn} onMove={tryMove} onCommand={onVoiceCommand} />}
            </div>
            <div className="dock" data-coach-floor>
              <button onClick={takeBack} disabled={state.history.length === 0 || (state.playerColor === 'b' && state.history.length === 1)}>
                <Icon name="undo" /> Take back
              </button>
              <button onClick={() => void onHint()} disabled={!myTurn || asking === 'hint'}>
                <Icon name="hint" /> {asking === 'hint' ? '…' : 'Hint'}
              </button>
              <button
                aria-expanded={menu}
                onClick={() => {
                  setMenu((v) => !v);
                  setResigning(false);
                }}
              >
                <Icon name="more" /> More
              </button>
            </div>
            {menu && (
              <div className="game-menu">
                <button
                  onClick={() => {
                    setPanel((p) => (p ? null : 'moves'));
                    setMenu(false);
                  }}
                >
                  <Icon name="list" /> {panel ? 'Hide moves' : 'Moves so far'}
                </button>
                <button
                  onClick={() => {
                    setOrientation((o) => (o === 'w' ? 'b' : 'w'));
                    setMenu(false);
                  }}
                >
                  <Icon name="flip" /> Flip board
                </button>
                <button
                  onClick={() => {
                    void update({ showIdeas: !settings.showIdeas });
                    setMenu(false);
                  }}
                >
                  <Icon name="ideas" /> {settings.showIdeas ? 'Hide best moves' : 'Show best moves'}
                </button>
                <button
                  onClick={() => {
                    void update({ appearance: dark ? 'light' : 'dark' });
                    setMenu(false);
                  }}
                >
                  <Icon name={dark ? 'sun' : 'moon'} /> {dark ? 'Light mode' : 'Dark mode'}
                </button>
                <button onClick={sharePgn} disabled={state.history.length === 0}>
                  <Icon name="share" /> Share game
                </button>
                <button
                  disabled={over || state.history.length === 0}
                  onClick={() => {
                    if (!resigning) {
                      setResigning(true);
                      return;
                    }
                    setMenu(false);
                    void game.resign();
                  }}
                >
                  <Icon name="flag" /> {resigning ? 'Tap again to resign' : 'Resign'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <TileMarks links={marks} framed={framed} white={orientation === 'w'} lender={coachTiles} />
    </div>
  );
}
