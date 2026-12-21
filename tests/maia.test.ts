import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode, eloCategory, encodeFen, MAIA_MOVES, mirrorUci, sampleMove, BOARD_SIZE } from '../src/maia/encode';
import { BOOK_PLIES, bookMoves, pickBookMove } from '../src/maia/book';
import refs from './fixtures/maia2-reference.json';

type Ref = { fen: string; elo: number; eloCategory: number; boardOnes: number[]; legal: number[]; top: [string, number][]; win: number };
const REFS = refs as Ref[];

describe('Maia-2 encoding matches the official Python preprocessing', () => {
  it('has the 1880-move policy vocabulary', () => {
    expect(MAIA_MOVES).toHaveLength(1880);
    expect(new Set(MAIA_MOVES).size).toBe(1880);
  });

  it.each(REFS.map((r) => [r.fen, r] as const))('%s', (_fen, r) => {
    const enc = encodeFen(r.fen);
    const ones = [...enc.board.keys()].filter((i) => enc.board[i] === 1);
    expect(enc.board).toHaveLength(BOARD_SIZE);
    expect(ones).toEqual(r.boardOnes);
    expect([...enc.legal].sort((a, b) => a - b)).toEqual(r.legal);
    expect(eloCategory(r.elo)).toBe(r.eloCategory);
  });

  it('maps rating buckets and mirrors moves', () => {
    expect([1000, 1099, 1100, 1250, 1999, 2000, 2500].map(eloCategory)).toEqual([0, 0, 1, 2, 9, 10, 10]);
    expect(mirrorUci('e7e5')).toBe('e2e4');
    expect(mirrorUci('a2a1q')).toBe('a7a8q');
  });
});

describe('decoding and sampling', () => {
  const enc = encodeFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
  const logits = new Float32Array(1880).fill(-5);
  // Make e7e5 (stored mirrored as e2e4) and c7c5 likely.
  logits[MAIA_MOVES.indexOf('e2e4')] = 3;
  logits[MAIA_MOVES.indexOf('c2c4')] = 2;
  const pred = decode(enc, logits, 0.2);

  it('softmaxes over legal moves in the real orientation', () => {
    expect(pred.moves[0]!.uci).toBe('e7e5');
    expect(pred.moves[1]!.uci).toBe('c7c5');
    expect(pred.moves.reduce((a, m) => a + m.p, 0)).toBeCloseTo(1, 5);
    expect(pred.moves).toHaveLength(20);
    // value 0.2 for the side to move (Black) → White 0.4
    expect(pred.winWhite).toBeCloseTo(0.4, 5);
  });

  it('can be restricted to the engine\'s sound moves', async () => {
    const { restrictTo } = await import('../src/maia/encode');
    const r = restrictTo(pred, ['c7c5', 'g8f6']);
    expect(r.moves.map((m) => m.uci)).toEqual(['c7c5', 'g8f6']);
    expect(r.moves.reduce((a, m) => a + m.p, 0)).toBeCloseTo(1, 6);
    const none = restrictTo({ moves: [{ uci: 'a7a6', p: 0 }, { uci: 'h7h6', p: 0 }], winWhite: 0.5 }, ['a7a6', 'h7h6']);
    expect(none.moves.map((m) => m.p)).toEqual([0.5, 0.5]);
  });

  it('samples only among plausible moves', () => {
    expect(sampleMove(pred, () => 0)).toBe('e7e5');
    expect(sampleMove(pred, () => 0.99)).toBe('c7c5');
  });
});

describe('opening book for the first plies', () => {
  it('weights continuations by how many named lines use them', () => {
    const after = bookMoves(['e4', 'e5']);
    expect(after[0]!.san).toBe('Nf3');
    expect(after.map((m) => m.san)).toContain('f4');
    expect(pickBookMove(['e4', 'e5', 'Nf3'], () => 0)).toBeTruthy();
  });
  it('stops after the book plies or when out of book', () => {
    expect(pickBookMove(Array(BOOK_PLIES).fill('e4'))).toBeNull();
    expect(pickBookMove(['a4', 'h5'])).toBeNull();
  });
});

const MODEL = join(__dirname, '..', 'public', 'maia', 'maia2-rapid.onnx');
describe.skipIf(!existsSync(MODEL))('ONNX model parity (onnxruntime-web, as in the browser)', () => {
  it('reproduces the PyTorch top moves', async () => {
    const ort = await import('onnxruntime-web');
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(readFileSync(MODEL), { executionProviders: ['wasm'] });
    for (const r of REFS) {
      const enc = encodeFen(r.fen);
      const cat = BigInt(eloCategory(r.elo));
      const out = await session.run({
        boards: new ort.Tensor('float32', enc.board, [1, 18, 8, 8]),
        elo_self: new ort.Tensor('int64', BigInt64Array.from([cat]), [1]),
        elo_oppo: new ort.Tensor('int64', BigInt64Array.from([cat]), [1]),
      });
      const pred = decode(enc, out.policy!.data as Float32Array, (out.value!.data as Float32Array)[0]!);
      expect(pred.moves[0]!.uci).toBe(r.top[0]![0]);
      for (const [uci, p] of r.top) {
        expect(Math.abs(pred.moves.find((m) => m.uci === uci)!.p - p)).toBeLessThan(0.02);
      }
      expect(Math.abs(pred.winWhite - r.win)).toBeLessThan(0.02);
    }
  }, 60_000);
});
