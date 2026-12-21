import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { BOARD, HL } from './theme';
import type { Color } from 'chess.js';
import { useGame, opponentLabel, type HumanOpponent } from '../game/useGame';
import { MaiaDownload, useMaiaStatus } from './MaiaDownload';
import { useSettings, useSpeak } from '../settings';
import { VoiceBar } from './VoiceBar';
import { engineMoveSpeech, verdictSpeech } from '../voice/speech';
import { repeatLast, stopSpeaking } from '../voice/voice';
import type { VoiceCommand } from '../voice/listen';
import { CoachPanel } from './CoachPanel';
import { getEngine } from '../engine/engine';
import { COACH_DEPTH, toWhite } from '../coach/analyze';
import { scoreToCp } from '../engine/uci';
import { pvToSan, detectPhase } from '../game/chessUtil';
import type { HintContext } from '../ai/coach';
import { identifyOpening } from '../game/openings';
import { BoardArrows } from './BoardArrows';
import { IdeasLine, IdeasToggle, ideaArrows, useIdeas } from './Ideas';

export function PlayScreen({ onReview }: { onReview: (gameId: string) => void }) {
  const { settings, update } = useSettings();
  const strength = useMemo(
    () => ({ skill: settings.skill, elo: settings.useElo ? settings.elo : undefined }),
    [settings.skill, settings.useElo, settings.elo],
  );
  const maia = useMaiaStatus();
  const useMaia = settings.opponent === 'maia';
  const human: HumanOpponent | null = useMemo(
    () => (useMaia ? { elo: settings.maiaElo, playerElo: settings.playerRating } : null),
    [useMaia, settings.maiaElo, settings.playerRating],
  );
  const game = useGame(strength, human);
  const { state } = game;
  const [orientation, setOrientation] = useState<Color>('w');
  const [selected, setSelected] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  const myTurn = state.status === 'playing' && !state.engineThinking && game.chess.current.turn() === state.playerColor;

  const tryMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const ok = game.playerMove(from, to, promotion);
      setSelected(null);
      return ok;
    },
    [game],
  );

  const onSquareClick = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (!myTurn) return;
    if (selected && game.legalTargets(selected).includes(square)) {
      tryMove(selected, square);
      return;
    }
    if (piece && piece.pieceType[0] === state.playerColor) setSelected(square);
    else setSelected(null);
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
      for (const t of game.legalTargets(selected)) {
        styles[t] = HL.target;
      }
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

  const exportPgn = () => {
    const pgn = game.pgn();
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-tutor-${new Date().toISOString().slice(0, 10)}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
    void navigator.clipboard?.writeText(pgn).catch(() => undefined);
  };

  // ---- Voice coaching -------------------------------------------------------------------
  const speak = useSpeak();
  const [voiceRequest, setVoiceRequest] = useState<{ command: 'hint' | 'why'; n: number } | null>(null);

  // Announce the engine's verdict on each of your moves, then the engine's reply (queued in order).
  const spokenAnalysis = useRef(state.lastAnalysis);
  useEffect(() => {
    const a = state.lastAnalysis;
    if (a === spokenAnalysis.current) return;
    spokenAnalysis.current = a;
    if (settings.speakMoves && a) speak(verdictSpeech(a), true);
  }, [state.lastAnalysis, settings.speakMoves, speak]);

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

  const onVoiceCommand = useCallback(
    (c: VoiceCommand) => {
      if (c === 'hint' || c === 'why') setVoiceRequest((r) => ({ command: c, n: (r?.n ?? 0) + 1 }));
      else if (c === 'undo') {
        game.undo();
        speak('Move taken back.');
      } else if (c === 'flip') setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      else repeatLast({ rate: settings.voiceRate, voiceName: settings.voiceName });
    },
    [game, speak, settings.voiceRate, settings.voiceName],
  );

  const opening = useMemo(() => identifyOpening(state.history.map((m) => m.san)), [state.history]);
  const ideas = useIdeas(myTurn ? state.fen : null, settings.showIdeas);
  const arrows = useMemo(() => ideaArrows(state.fen, ideas), [state.fen, ideas]);

  return (
    <div className="screen play">
      <div className="status-bar">
        <span>
          You: {state.playerColor === 'w' ? 'White' : 'Black'} vs {opponentLabel(strength, human)}
        </span>
        <span className="muted">
          {state.engineThinking ? 'Engine thinking…' : state.status === 'over' ? state.resultText : myTurn ? 'Your move' : ''}
        </span>
      </div>
      {game.opponentNote && <div className="opponent-note">{game.opponentNote}</div>}
      {opening && (
        <div className="opening-line muted">
          {opening.eco} · {opening.name}
        </div>
      )}
      <div className="board-wrap">
        <Chessboard
          options={{
            ...BOARD,
            id: 'play',
            position: state.fen,
            boardOrientation: orientation === 'w' ? 'white' : 'black',
            onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare, targetSquare) : false),
            canDragPiece: ({ piece }) => myTurn && piece.pieceType[0] === state.playerColor,
            onSquareClick,
            squareStyles,
            animationDurationInMs: 150,
          }}
        />
        <BoardArrows arrows={arrows} orientation={orientation === 'w' ? 'white' : 'black'} />
      </div>

      <div className="ideas-bar">
        <IdeasToggle />
        {settings.showIdeas && myTurn ? <IdeasLine list={ideas} /> : settings.showIdeas ? <span className="muted small">Ideas show on your move.</span> : null}
      </div>

      {state.status === 'over' && (
        <div className="card result">
          <strong>{state.resultText}</strong>
          <div className="row">
            {state.savedGameId && <button onClick={() => onReview(state.savedGameId!)}>Review game</button>}
            <button onClick={() => setShowNew(true)}>New game</button>
          </div>
        </div>
      )}

      {settings.voiceInput && state.status === 'playing' && (
        <VoiceBar fen={state.fen} canMove={myTurn} onMove={tryMove} onCommand={onVoiceCommand} />
      )}

      <CoachPanel
        fen={state.fen}
        analysis={state.lastAnalysis}
        thinking={state.coachThinking}
        getHintContext={getHintContext}
        canHint={myTurn}
        voiceRequest={voiceRequest}
      />


      <div className="controls">
        <button onClick={game.undo} disabled={state.history.length === 0}>
          Undo
        </button>
        <button onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}>Flip</button>
        <button onClick={exportPgn} disabled={state.history.length === 0}>
          PGN
        </button>
        <button onClick={() => void game.resign()} disabled={state.status !== 'playing' || state.history.length === 0}>
          Resign
        </button>
        <button onClick={() => setShowNew((v) => !v)}>New</button>
      </div>

      {showNew && (
        <div className="card">
          <div className="segmented">
            <button className={!useMaia ? 'primary' : ''} onClick={() => void update({ opponent: 'stockfish' })}>
              Stockfish
            </button>
            <button className={useMaia ? 'primary' : ''} onClick={() => void update({ opponent: 'maia' })}>
              Maia (human-like)
            </button>
          </div>
          {useMaia ? (
            <>
              <p className="note">
                Maia is trained on millions of human games and plays the moves a player of that rating would, mistakes included. The coach still grades
                every move with Stockfish.
              </p>
              <label className="field">
                <span>Maia plays like: {settings.maiaElo >= 2000 ? '2000+' : `~${settings.maiaElo}`}</span>
                <input type="range" min={1100} max={2000} step={100} value={settings.maiaElo} onChange={(e) => void update({ maiaElo: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Your rating: ~{settings.playerRating}</span>
                <input type="range" min={800} max={2400} step={50} value={settings.playerRating} onChange={(e) => void update({ playerRating: Number(e.target.value) })} />
              </label>
              <MaiaDownload status={maia.status} onChange={maia.refresh} compact />
            </>
          ) : (
            <>
              <label className="field">
                <span>Engine strength: {settings.useElo ? `Elo ${settings.elo}` : `Skill ${settings.skill} / 20`}</span>
                {settings.useElo ? (
                  <input type="range" min={1320} max={3190} step={10} value={settings.elo} onChange={(e) => void update({ elo: Number(e.target.value) })} />
                ) : (
                  <input type="range" min={0} max={20} value={settings.skill} onChange={(e) => void update({ skill: Number(e.target.value) })} />
                )}
              </label>
              <label className="check">
                <input type="checkbox" checked={settings.useElo} onChange={(e) => void update({ useElo: e.target.checked })} /> Limit by Elo instead
                of skill level
              </label>
            </>
          )}
          <div className="row">
            <button
              className="primary"
              disabled={useMaia && maia.status !== 'downloaded'}
              onClick={() => {
                game.newGame('w');
                setOrientation('w');
                setShowNew(false);
              }}
            >
              Play White
            </button>
            <button
              className="primary"
              disabled={useMaia && maia.status !== 'downloaded'}
              onClick={() => {
                game.newGame('b');
                setOrientation('b');
                setShowNew(false);
              }}
            >
              Play Black
            </button>
          </div>
        </div>
      )}

      <div className="movelist">
        {state.history.map((m, i) => (
          <span key={i} className={state.analyses[i] ? `mv v-${state.analyses[i]!.verdict}` : 'mv'}>
            {i % 2 === 0 && <span className="num">{i / 2 + 1}.</span>}
            {m.san}
          </span>
        ))}
      </div>
    </div>
  );
}
