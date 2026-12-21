import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { findEngineIdea, ideaKinds, lineSacrifices, materialAt, offersMaterial, MIN_GAP } from '../src/drills/ideas';
import { puzzlesFromAnalyses, duePuzzles } from '../src/drills/srs';
import type { MoveAnalysis } from '../src/coach/types';

// Italian Game after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.O-O Nf6, White to move.
const ITALIAN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 6 5';

function analysis(fen: string, bestUci: string, playedUci: string, bestCp: number, secondCp: number, extra: Partial<MoveAnalysis> = {}): MoveAnalysis {
  const c = new Chess(fen);
  const best = c.move({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), promotion: bestUci[4] });
  const played = new Chess(fen).move({ from: playedUci.slice(0, 2), to: playedUci.slice(2, 4), promotion: playedUci[4] });
  return {
    ply: 8,
    color: best.color,
    san: played.san,
    uci: playedUci,
    fenBefore: fen,
    fenAfter: 'y',
    bestSan: best.san,
    bestUci,
    bestLineSan: [best.san],
    replyLineSan: [],
    alternatives: [
      { san: best.san, uci: bestUci, cp: bestCp },
      { san: played.san, uci: playedUci, cp: secondCp },
    ],
    evalBeforeWhite: best.color === 'w' ? bestCp : -bestCp,
    evalAfterWhite: 0,
    cpLoss: 0,
    verdict: 'inaccuracy',
    phase: 'middlegame',
    tags: [],
    ...extra,
  };
}

describe('counterintuitive move kinds', () => {
  it('flags a piece sacrifice: Bxf7+ gives a bishop for a pawn', () => {
    const m = new Chess(ITALIAN).move('Bxf7+');
    expect(offersMaterial(m)).toBe(true);
    expect(ideaKinds(analysis(ITALIAN, 'c4f7', 'd2d3', 100, 0))).toContain('sacrifice');
  });

  it('does not call a defended developing move a sacrifice', () => {
    expect(offersMaterial(new Chess(ITALIAN).move('Nc3'))).toBe(false);
  });

  it('flags a quiet move when the natural alternative was a capture or check', () => {
    // The player grabbed Nxe5; the quiet d3 was better.
    expect(ideaKinds(analysis(ITALIAN, 'd2d3', 'f3e5', 80, -20))).toEqual(['quiet_move']);
    // Same quiet best move, but the alternative was also quiet: nothing counterintuitive.
    expect(ideaKinds(analysis(ITALIAN, 'd2d3', 'b1c3', 80, -20))).toEqual([]);
  });

  it('flags a retreat', () => {
    expect(ideaKinds(analysis(ITALIAN, 'c4b3', 'f3e5', 80, -20))).toContain('retreat');
  });

  it('flags an underpromotion', () => {
    // White pawn on e7; knight promotion.
    const fen = '8/4P2k/8/8/8/8/8/K7 w - - 0 1';
    expect(ideaKinds(analysis(fen, 'e7e8n', 'e7e8q', 50, -50))).toContain('underpromotion');
  });

  it('flags a middlegame king walk but not castling', () => {
    const fen = 'r4rk1/pp3ppp/2n5/3q4/3P4/8/PP3PPP/R2Q1RK1 w - - 0 15';
    expect(ideaKinds(analysis(fen, 'g1h1', 'd1d3', 50, -60))).toContain('king_walk');
    const castle = 'r3k2r/pppq1ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQ1PPP/R3K2R w KQkq - 0 8';
    expect(ideaKinds(analysis(castle, 'e1g1', 'a2a3', 50, -60))).not.toContain('king_walk');
  });

  it('counts an even exchange as no material loss', () => {
    // 3...exd4 4.Nxd4 Nxd4 5.Qxd4: even trades
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq - 0 3';
    expect(materialAt(fen, ['exd4', 'Nxd4', 'Nxd4', 'Qxd4'], 4)?.delta).toBe(0);
    expect(lineSacrifices(fen, ['exd4', 'Nxd4', 'Nxd4', 'Qxd4'])).toBe(false);
  });

  it('ignores engine lines that stop mid-exchange', () => {
    // 4.Bxf7+ Kxf7 5.Ng5+ Kg8 6.Qf3 Qxg5: the line ends on a capture, so it proves nothing
    expect(lineSacrifices(ITALIAN, ['Bxf7+', 'Kxf7', 'Ng5+', 'Kg8', 'Qf3', 'Qxg5'])).toBe(false);
    // 4.Bxf7+ Kxf7 5.Ng5+ Kg8 6.d4: bishop for pawn, and still down at the end
    expect(lineSacrifices(ITALIAN, ['Bxf7+', 'Kxf7', 'Ng5+', 'Kg8', 'd4', 'h6'])).toBe(true);
  });
});

describe('engine-idea gate', () => {
  it('accepts a sacrifice the player missed with a clear gap', () => {
    const idea = findEngineIdea(analysis(ITALIAN, 'c4f7', 'd2d3', 150, 20));
    expect(idea?.kinds).toContain('sacrifice');
    expect(idea!.gap).toBeGreaterThanOrEqual(MIN_GAP);
  });
  it('rejects when the player found it, the gap is small, the position is lost, or anything wins', () => {
    expect(findEngineIdea(analysis(ITALIAN, 'c4f7', 'c4f7', 150, 20))).toBeNull();
    expect(findEngineIdea(analysis(ITALIAN, 'c4f7', 'd2d3', 60, 20))).toBeNull();
    expect(findEngineIdea(analysis(ITALIAN, 'c4f7', 'd2d3', -400, -700))).toBeNull();
    expect(findEngineIdea(analysis(ITALIAN, 'c4f7', 'd2d3', 900, 600))).toBeNull();
  });
  it('rejects natural moves even with a big gap', () => {
    // Nc3 instead of d3: a plain developing move is not an "engine idea".
    expect(findEngineIdea(analysis(ITALIAN, 'b1c3', 'd2d3', 150, 20))).toBeNull();
  });
});

describe('idea puzzles in the drill deck', () => {
  it('creates an idea puzzle next to a mistake puzzle for the same position, and filters by kind', () => {
    const m = analysis(ITALIAN, 'c4f7', 'd2d3', 150, 20, { verdict: 'mistake' });
    const ps = puzzlesFromAnalyses([{ gameId: 'g', createdAt: 0, moves: [m] }], new Set(), 1000);
    expect(ps.map((p) => [p.id, p.kind])).toEqual([
      ['g:8:idea', 'idea'],
      ['g:8', 'mistake'],
    ]);
    expect(ps[0]!.ideas).toContain('sacrifice');
    expect(duePuzzles(ps, 1000, { kind: 'idea' }).map((p) => p.id)).toEqual(['g:8:idea']);
    expect(duePuzzles(ps, 1000, { kind: 'idea', idea: 'retreat' })).toEqual([]);
    // puzzles stored before ideas existed have no kind and count as mistakes
    const legacy = { ...ps[1]!, kind: undefined };
    expect(duePuzzles([legacy], 1000, { kind: 'mistake' })).toHaveLength(1);
  });
});
