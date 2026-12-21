import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/imports.json';
import { fromChessCom, fromLichess, parseLichessNdjson, replaySan, type ChessComGame, type LichessGame } from '../src/importer/parse';
import { dedupe } from '../src/importer/importer';

// Real public games captured from the Lichess and Chess.com APIs (2026-12-20), trimmed to the fields we use.
const li = fixtures.lichess as unknown as LichessGame[];
const cc = fixtures.chesscom as unknown as ChessComGame[];

describe('Lichess import', () => {
  it('converts a game, finds the player colour and the result', () => {
    const asBlack = fromLichess(li[0]!, 'Thibault'); // username match is case-insensitive
    expect(asBlack).toMatchObject({ id: `li_${li[0]!.id}`, playerColor: 'b', result: '0-1', source: 'lichess' });
    expect(asBlack!.sanMoves.length).toBe(asBlack!.uciMoves.length);
    expect(asBlack!.sanMoves[0]).toBe('d4');
    expect(asBlack!.engineLevel).toContain('dadly77');
    expect(fromLichess(li[1]!, 'thibault')?.playerColor).toBe('w');
  });

  it('skips games of other users, variants, and games in progress', () => {
    expect(fromLichess(li[0]!, 'someone_else')).toBeNull();
    expect(fromLichess({ ...li[0]!, variant: 'chess960' }, 'thibault')).toBeNull();
    expect(fromLichess({ ...li[0]!, winner: undefined, status: 'started' }, 'thibault')).toBeNull();
  });

  it('parses ndjson and ignores malformed lines', () => {
    const text = `${JSON.stringify(li[0])}\nnot json\n\n${JSON.stringify(li[1])}\n`;
    expect(parseLichessNdjson(text, 'thibault').map((g) => g.id)).toEqual([`li_${li[0]!.id}`, `li_${li[1]!.id}`]);
  });

  it('rejects illegal move lists', () => {
    expect(fromLichess({ ...li[0]!, moves: 'e4 e5 Ke3 Ke6 Kf4 Kf6 Kg5 Kxg5' }, 'thibault')).toBeNull();
    expect(replaySan(['e4', 'e5', 'Qh5', 'Ke7', 'Qxe5#'])).not.toBeNull();
  });
});

describe('Chess.com import', () => {
  it('reads the PGN (with clock comments) and the result', () => {
    const g = fromChessCom(cc[0]!, 'hikaru');
    expect(g).not.toBeNull();
    expect(g!.id).toBe(`cc_${cc[0]!.uuid}`);
    expect(g!.source).toBe('chesscom');
    expect(['1-0', '0-1', '1/2-1/2']).toContain(g!.result);
    expect(g!.uciMoves.length).toBeGreaterThan(8);
    const winnerIsWhite = cc[0]!.white?.result === 'win';
    expect(g!.result).toBe(winnerIsWhite ? '1-0' : '0-1');
  });

  it('skips non-standard rules and custom start positions', () => {
    expect(fromChessCom({ ...cc[0]!, rules: 'chess960' }, 'hikaru')).toBeNull();
    expect(fromChessCom({ ...cc[0]!, initial_setup: '8/8/8/8/8/8/8/K6k w - - 0 1' }, 'hikaru')).toBeNull();
  });

  it('maps draws', () => {
    const draw = { ...cc[0]!, white: { ...cc[0]!.white, result: 'repetition' }, black: { ...cc[0]!.black, result: 'repetition' } };
    expect(fromChessCom(draw, 'hikaru')?.result).toBe('1/2-1/2');
  });
});

describe('dedupe', () => {
  it('keeps only games not already stored', () => {
    const a = fromLichess(li[0]!, 'thibault')!;
    const b = fromLichess(li[1]!, 'thibault')!;
    expect(dedupe([a, b], new Set([a.id]))).toEqual({ fresh: [b], skipped: 1 });
  });
});
