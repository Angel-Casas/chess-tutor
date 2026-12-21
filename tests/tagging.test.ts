import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { tagMistake, materialSwing } from '../src/coach/tagging';
import { buildWeaknessProfile } from '../src/coach/weakness';
import { detectPhase } from '../src/game/chessUtil';
import { identifyOpening, OPENINGS } from '../src/game/openings';
import type { MoveAnalysis, WeaknessTag } from '../src/coach/types';

const MATE = 10_000;

describe('phase detection', () => {
  it('opening at the start, endgame with little material, middlegame otherwise', () => {
    expect(detectPhase(new Chess().fen(), 0)).toBe('opening');
    expect(detectPhase('r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R2QKB1R w KQ - 0 10', 24)).toBe('middlegame');
    expect(detectPhase('8/5pk1/6p1/8/3R4/6P1/5PK1/3r4 w - - 0 40', 80)).toBe('endgame');
  });
});

describe('materialSwing', () => {
  it('counts a full exchange, not half of it', () => {
    // 1.e4 d5 2.exd5 Qxd5: pawn trade, net 0 for White
    const fen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(materialSwing(fen, ['e4d5', 'd8d5'], 'w', 1)).toBe(0);
  });
});

describe('mistake tagging', () => {
  it('only tags mistakes and blunders', () => {
    expect(
      tagMistake({ fenBefore: new Chess().fen(), playedUci: 'e2e4', bestPv: ['e2e4'], replyPv: [], bestCp: 30, playedCp: 30, verdict: 'best', ply: 0 }),
    ).toEqual([]);
  });

  it('tags a hanging piece when the reply wins undefended material', () => {
    // 1.d4 d5 2.Nc3 Nf6, White to move.
    const pos = 'rnbqkb1r/ppp1pppp/5n2/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 2 3';
    const tags = tagMistake({
      fenBefore: pos,
      playedUci: 'c3b5', // knight to b5, harmless square: not a hanging case
      bestPv: ['c1f4'],
      replyPv: ['c7c6'],
      bestCp: 20,
      playedCp: -40,
      verdict: 'mistake',
      ply: 4,
    });
    expect(tags).not.toContain('hanging_piece');
    // Knight to e4?? is taken by the d5 pawn: dxe4 wins a knight for nothing.
    const tags2 = tagMistake({
      fenBefore: pos,
      playedUci: 'c3e4',
      bestPv: ['c1f4'],
      replyPv: ['d5e4', 'e2e3'],
      bestCp: 20,
      playedCp: -280,
      verdict: 'blunder',
      ply: 4,
    });
    expect(tags2).toContain('hanging_piece');
    expect(tags2).toContain('opening_phase');
  });

  it('tags a missed tactic when the best line wins material', () => {
    // White can capture an undefended black knight on e5 with the d4 pawn.
    const pos = 'r1bqkb1r/pppp1ppp/5n2/4n3/3P4/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 5';
    const tags = tagMistake({
      fenBefore: pos,
      playedUci: 'b1c3',
      bestPv: ['d4e5', 'f6g4'],
      replyPv: ['e5f3', 'd1f3'],
      bestCp: 320,
      playedCp: 20,
      verdict: 'blunder',
      ply: 8,
    });
    expect(tags).toContain('missed_tactic');
  });

  it('tags a missed forced mate as a missed tactic', () => {
    // Back-rank mate available: Rd8#
    const pos = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30';
    const tags = tagMistake({
      fenBefore: pos,
      playedUci: 'g1f1',
      bestPv: ['d1d8'],
      replyPv: ['g8f8'],
      bestCp: MATE - 1,
      playedCp: 500,
      verdict: 'blunder',
      ply: 60,
    });
    expect(tags).toContain('missed_tactic');
    expect(tags).toContain('endgame_technique');
  });

  it('tags king safety when weakening the castled king and walking into mate', () => {
    // White castled kingside and pushes the g-pawn in front of the king.
    const pos = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w kq - 0 6';
    const tags = tagMistake({
      fenBefore: pos,
      playedUci: 'g2g4',
      bestPv: ['c2c3'],
      replyPv: ['f6g4'],
      bestCp: 30,
      playedCp: -250,
      verdict: 'mistake',
      ply: 10,
    });
    expect(tags).toContain('king_safety');
  });
});

describe('weakness profile', () => {
  const mk = (tags: WeaknessTag[], cpLoss: number, phase: MoveAnalysis['phase'] = 'middlegame'): MoveAnalysis =>
    ({
      ply: 0,
      color: 'w',
      san: 'e4',
      uci: 'e2e4',
      fenBefore: 'x',
      fenAfter: 'y',
      bestSan: 'd4',
      bestUci: 'd2d4',
      bestLineSan: [],
      replyLineSan: [],
      alternatives: [],
      evalBeforeWhite: 0,
      evalAfterWhite: 0,
      cpLoss,
      verdict: 'mistake',
      phase,
      tags,
    }) as MoveAnalysis;

  it('ranks the top 3 recurring weaknesses by count then cp loss', () => {
    const p = buildWeaknessProfile([
      { moves: [mk(['hanging_piece'], 300), mk(['missed_tactic'], 200), mk(['king_safety'], 900)] },
      { moves: [mk(['hanging_piece', 'opening_phase'], 400, 'opening'), mk(['missed_tactic'], 150)] },
      { moves: [mk(['hanging_piece'], 500), mk(['endgame_technique'], 120, 'endgame')] },
    ]);
    expect(p.top.map((t) => t.tag)).toEqual(['hanging_piece', 'missed_tactic', 'king_safety']);
    expect(p.top[0]).toMatchObject({ count: 3, games: 3, totalCpLoss: 1200 });
    expect(p.gamesAnalyzed).toBe(3);
    expect(p.byPhase.opening).toBe(1);
    expect(p.byPhase.endgame).toBe(1);
  });

  it('is empty with no games', () => {
    expect(buildWeaknessProfile([]).top).toEqual([]);
  });
});

describe('openings dataset', () => {
  it('every bundled opening is a legal move sequence', () => {
    for (const o of OPENINGS) {
      const c = new Chess();
      for (const m of o.moves) expect(() => c.move(m), `${o.name}: ${m}`).not.toThrow();
    }
  });
  it('identifies the longest matching opening', () => {
    expect(identifyOpening(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3'])?.name).toBe(
      'Sicilian Defense: Najdorf Variation',
    );
    expect(identifyOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'])?.eco).toBe('C65');
    expect(identifyOpening(['h4'])).toBeNull();
  });
});
