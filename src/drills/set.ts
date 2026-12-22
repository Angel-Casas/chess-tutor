/**
 * Puzzles that come with the app, so there is something to solve before your first game. They are
 * positions from test games between engines, where exactly one move wins; built and checked
 * by scripts/make-puzzles.ts.
 */
import data from '../data/puzzles.json';
import type { SkillId } from '../coach/lesson';
import { detectPhase, playSanLine } from '../game/chessUtil';
import { START_EASE, type Puzzle } from './srs';

interface SetPuzzle {
  skill: SkillId;
  fen: string;
  /** Best line in SAN; the first move is the answer. */
  line: string[];
  /** Centipawns for the side to move after the best move. */
  cp: number;
}

export const SET_PUZZLES = data as SetPuzzle[];

export function setPuzzles(skill: SkillId, now: number): Puzzle[] {
  return SET_PUZZLES.filter((p) => p.skill === skill).flatMap((p, i) => {
    const m = playSanLine(p.fen, p.line.slice(0, 1))[0];
    if (!m) return [];
    const white = m.color === 'w' ? p.cp : -p.cp;
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    const [, , , , , move] = p.fen.split(' ');
    const ply = (Number(move) - 1) * 2 + (m.color === 'b' ? 1 : 0);
    return [
      {
        id: `set_${skill}:${i}`,
        kind: 'set' as const,
        gameId: `set_${skill}`,
        createdAt: now,
        due: now,
        interval: 0,
        ease: START_EASE,
        reps: 0,
        lapses: 0,
        tags: [],
        move: {
          ply,
          color: m.color,
          san: m.san,
          uci,
          fenBefore: p.fen,
          fenAfter: m.after,
          bestSan: m.san,
          bestUci: uci,
          bestLineSan: p.line,
          replyLineSan: p.line.slice(1),
          alternatives: [],
          evalBeforeWhite: white,
          evalAfterWhite: white,
          cpLoss: 0,
          verdict: 'best' as const,
          phase: detectPhase(p.fen, ply),
          tags: [],
        },
      },
    ];
  });
}
