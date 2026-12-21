import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess, type Color, type Move } from 'chess.js';
import { getEngine, type PlayStrength } from '../engine/engine';
import type { AnalysisResult } from '../engine/uci';
import { analyzeMove, COACH_DEPTH } from '../coach/analyze';
import type { MoveAnalysis } from '../coach/types';
import { accuracyFromCpLoss } from '../coach/classify';
import { pickKeyMoments } from '../coach/review';
import { db, type GameRecord } from '../db/db';
import { identifyOpening } from './openings';
import { predict } from '../maia/maia';
import { restrictTo, sampleMove } from '../maia/encode';
import { BOOK_PLIES, pickBookMove } from '../maia/book';

/** Human-like opponent settings; null = Stockfish at `strength`. */
export interface HumanOpponent {
  /** Rating Maia plays at. */
  elo: number;
  /** The player's rating (Maia's opponent rating input). */
  playerElo: number;
}

export function opponentLabel(s: PlayStrength, human: HumanOpponent | null): string {
  return human ? `Maia ~${human.elo >= 2000 ? '2000+' : human.elo}` : `Stockfish (${strengthLabel(s)})`;
}

/**
 * Human-like move. Maia-2 wasn't trained on the first 10 plies, so there the bot follows the
 * bundled opening lines, or, out of book, lets Maia choose among the engine's top 4 moves.
 * After that it samples Maia's predicted human moves at the chosen rating.
 */
async function humanMove(c: Chess, h: HumanOpponent): Promise<string | null> {
  const history = c.history();
  const book = pickBookMove(history);
  if (book) {
    const m = new Chess(c.fen()).move(book);
    return `${m.from}${m.to}${m.promotion ?? ''}`;
  }
  let pred = await predict(c.fen(), h.elo, h.playerElo);
  if (history.length < BOOK_PLIES) {
    const res = await getEngine().analyze(c.fen(), { depth: 10, multipv: 4 });
    const sound = res.lines.map((l) => l.pv[0]).filter((u): u is string => !!u);
    if (sound.length) pred = restrictTo(pred, sound);
  }
  return sampleMove(pred);
}

export type GameStatus = 'playing' | 'over';

export interface GameState {
  fen: string;
  history: Move[];
  playerColor: Color;
  status: GameStatus;
  result: string | null;
  resultText: string | null;
  engineThinking: boolean;
  coachThinking: boolean;
  analyses: Record<number, MoveAnalysis>;
  lastAnalysis: MoveAnalysis | null;
  savedGameId: string | null;
}

const uciOf = (m: Move) => `${m.from}${m.to}${m.promotion ?? ''}`;

function describeEnd(c: Chess): { result: string; text: string } {
  if (c.isCheckmate()) {
    const winner = c.turn() === 'w' ? 'Black' : 'White';
    return { result: winner === 'White' ? '1-0' : '0-1', text: `Checkmate: ${winner} wins` };
  }
  if (c.isStalemate()) return { result: '1/2-1/2', text: 'Draw by stalemate' };
  if (c.isThreefoldRepetition()) return { result: '1/2-1/2', text: 'Draw by threefold repetition' };
  if (c.isInsufficientMaterial()) return { result: '1/2-1/2', text: 'Draw: insufficient material' };
  return { result: '1/2-1/2', text: 'Draw (50-move rule)' };
}

export function strengthLabel(s: PlayStrength): string {
  return s.elo ? `Elo ${s.elo}` : `Skill ${s.skill}`;
}

export function useGame(strength: PlayStrength, human: HumanOpponent | null = null) {
  const chessRef = useRef(new Chess());
  const versionRef = useRef(0);
  const beforeCache = useRef(new Map<string, AnalysisResult>());
  const strengthRef = useRef(strength);
  strengthRef.current = strength;
  const humanRef = useRef(human);
  humanRef.current = human;
  const [opponentNote, setOpponentNote] = useState<string | null>(null);

  const [state, setState] = useState<GameState>(() => ({
    fen: chessRef.current.fen(),
    history: [],
    playerColor: 'w',
    status: 'playing',
    result: null,
    resultText: null,
    engineThinking: false,
    coachThinking: false,
    analyses: {},
    lastAnalysis: null,
    savedGameId: null,
  }));
  const stateRef = useRef(state);
  stateRef.current = state;

  const sync = useCallback((patch: Partial<GameState> = {}) => {
    const c = chessRef.current;
    setState((s) => ({ ...s, fen: c.fen(), history: c.history({ verbose: true }), ...patch }));
  }, []);

  /** Pre-computes the coach's multipv analysis for the position the player must move in. */
  const prepareBefore = useCallback((fen: string) => {
    if (beforeCache.current.has(fen)) return;
    void getEngine()
      .analyze(fen, { depth: COACH_DEPTH, multipv: 3 })
      .then((r) => beforeCache.current.set(fen, r));
  }, []);

  const saveGame = useCallback(async (result: string, analyses: Record<number, MoveAnalysis>, playerColor: Color) => {
    const c = chessRef.current;
    const moves = c.history({ verbose: true });
    if (moves.length === 0) return null;
    const sanMoves = moves.map((m) => m.san);
    const opening = identifyOpening(sanMoves);
    const id = `g_${Date.now()}`;
    c.setHeader('Event', 'Chess Tutor training game');
    c.setHeader('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
    c.setHeader('White', playerColor === 'w' ? 'You' : opponentLabel(strengthRef.current, humanRef.current));
    c.setHeader('Black', playerColor === 'b' ? 'You' : opponentLabel(strengthRef.current, humanRef.current));
    c.setHeader('Result', result);
    if (opening) c.setHeader('Opening', `${opening.eco} ${opening.name}`);
    const rec: GameRecord = {
      id,
      createdAt: Date.now(),
      pgn: c.pgn(),
      uciMoves: moves.map(uciOf),
      sanMoves,
      result,
      playerColor,
      engineLevel: opponentLabel(strengthRef.current, humanRef.current),
      opening: opening ? { eco: opening.eco, name: opening.name } : undefined,
    };
    await db.games.put(rec);
    // Store the live coach analysis if every player move was analyzed; Review can re-run it.
    const playerPlies = moves.map((m, i) => (m.color === playerColor ? i : -1)).filter((i) => i >= 0);
    const live = playerPlies.map((p) => analyses[p]).filter((a): a is MoveAnalysis => !!a);
    if (live.length === playerPlies.length && live.length > 0) {
      await db.analyses.put({
        gameId: id,
        createdAt: Date.now(),
        moves: live,
        accuracy: accuracyFromCpLoss(live.map((a) => a.cpLoss)),
        keyMomentPlies: pickKeyMoments(live).map((k) => k.ply),
      });
    }
    return id;
  }, []);

  const finishIfOver = useCallback(async (): Promise<boolean> => {
    const c = chessRef.current;
    if (!c.isGameOver()) return false;
    const { result, text } = describeEnd(c);
    const s = stateRef.current;
    sync({ status: 'over', result, resultText: text, engineThinking: false });
    const id = await saveGame(result, s.analyses, s.playerColor);
    setState((st) => ({ ...st, savedGameId: id }));
    return true;
  }, [saveGame, sync]);

  const engineReply = useCallback(async () => {
    const v = versionRef.current;
    const c = chessRef.current;
    setState((s) => ({ ...s, engineThinking: true }));
    let uci: string | null = null;
    const h = humanRef.current;
    if (h) {
      try {
        uci = await humanMove(c, h);
        setOpponentNote(null);
      } catch (e) {
        // Maia unavailable (not downloaded, or failed to load): Stockfish plays this move instead.
        setOpponentNote(`Maia couldn't move (${(e as Error).message}) Stockfish played instead.`);
      }
    }
    if (!uci) uci = await getEngine().playMove(c.fen(), strengthRef.current);
    if (v !== versionRef.current) return;
    if (uci) {
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
    sync({ engineThinking: false });
    if (await finishIfOver()) return;
    prepareBefore(c.fen());
  }, [finishIfOver, prepareBefore, sync]);

  const newGame = useCallback(
    (playerColor: Color) => {
      versionRef.current++;
      chessRef.current = new Chess();
      beforeCache.current.clear();
      getEngine().newGame();
      setState({
        fen: chessRef.current.fen(),
        history: [],
        playerColor,
        status: 'playing',
        result: null,
        resultText: null,
        engineThinking: false,
        coachThinking: false,
        analyses: {},
        lastAnalysis: null,
        savedGameId: null,
      });
      if (playerColor === 'b') void engineReply();
      else prepareBefore(chessRef.current.fen());
    },
    [engineReply, prepareBefore],
  );

  useEffect(() => {
    prepareBefore(chessRef.current.fen());
  }, [prepareBefore]);

  /** Attempts the player's move. Returns false if illegal or not the player's turn. */
  const playerMove = useCallback(
    (from: string, to: string, promotion = 'q'): boolean => {
      const s = stateRef.current;
      const c = chessRef.current;
      if (s.status !== 'playing' || s.engineThinking || c.turn() !== s.playerColor) return false;
      const fenBefore = c.fen();
      const ply = c.history().length;
      let move: Move;
      try {
        move = c.move({ from, to, promotion });
      } catch {
        return false;
      }
      const v = versionRef.current;
      sync({ coachThinking: true });
      void (async () => {
        const a = await analyzeMove(getEngine(), ply, fenBefore, uciOf(move), beforeCache.current.get(fenBefore));
        if (v !== versionRef.current) return;
        setState((st) => ({
          ...st,
          coachThinking: false,
          lastAnalysis: a,
          analyses: a ? { ...st.analyses, [ply]: a } : st.analyses,
        }));
        stateRef.current = { ...stateRef.current, analyses: a ? { ...stateRef.current.analyses, [ply]: a } : stateRef.current.analyses };
        if (await finishIfOver()) return;
        await engineReply();
      })();
      return true;
    },
    [engineReply, finishIfOver, sync],
  );

  const undo = useCallback(() => {
    const c = chessRef.current;
    const s = stateRef.current;
    if (c.history().length === 0) return;
    versionRef.current++;
    // Undo back to the player's turn.
    c.undo();
    while (c.history().length > 0 && c.turn() !== s.playerColor) c.undo();
    if (c.turn() !== s.playerColor) {
      // Player is Black and we are back at the start: let the engine move again.
      sync({ status: 'playing', result: null, resultText: null, engineThinking: false, coachThinking: false, lastAnalysis: null, analyses: {} });
      void engineReply();
      return;
    }
    const len = c.history().length;
    const analyses = Object.fromEntries(Object.entries(s.analyses).filter(([k]) => Number(k) < len));
    sync({
      status: 'playing',
      result: null,
      resultText: null,
      engineThinking: false,
      coachThinking: false,
      analyses,
      lastAnalysis: null,
      savedGameId: null,
    });
    prepareBefore(c.fen());
  }, [engineReply, prepareBefore, sync]);

  const resign = useCallback(async () => {
    const s = stateRef.current;
    if (s.status !== 'playing') return;
    versionRef.current++;
    const result = s.playerColor === 'w' ? '0-1' : '1-0';
    sync({ status: 'over', result, resultText: 'You resigned', engineThinking: false, coachThinking: false });
    const id = await saveGame(result, s.analyses, s.playerColor);
    setState((st) => ({ ...st, savedGameId: id }));
  }, [saveGame, sync]);

  const pgn = useCallback(() => chessRef.current.pgn(), []);
  const legalTargets = useCallback((square: string) => {
    try {
      return chessRef.current.moves({ square: square as never, verbose: true }).map((m) => m.to as string);
    } catch {
      return [];
    }
  }, []);
  const beforeAnalysis = useCallback((fen: string) => beforeCache.current.get(fen) ?? null, []);

  return { state, newGame, playerMove, undo, resign, pgn, legalTargets, beforeAnalysis, chess: chessRef, opponentNote };
}
