/**
 * Builds src/data/puzzles.json: positions where exactly one move wins, taken from quick games
 * between two loose engines, each with a difficulty (`need`): how deep the engine
 * must look to settle on the move, plus something for quiet moves and sacrifices.
 *
 *   npx rolldown scripts/make-puzzles.ts --platform node --format cjs --file /tmp/puzzles.cjs
 *   node /tmp/puzzles.cjs 30 > part.json      # number of games; prints a JSON list
 *
 * Run it a few times in parallel, then merge with scripts/merge-puzzles.mjs.
 */
import { Chess } from 'chess.js';
import { scoreToCp } from '../src/engine/uci';
import { PIECE_VALUE, pvToSan } from '../src/game/chessUtil';
import { chooseMove, opponentById } from '../src/opponents/opponents';
import { engine, quitEngine } from './node-engine';

const WIN = 200;
/** Every other move must leave the game roughly level or worse. */
const NOT_WIN = 110;
const CHECK_DEPTH = 18;
const PROBES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Quiet moves and sacrifices are harder to see than the search depth says. */
function hidden(fen: string, uci: string): number {
  const c = new Chess(fen);
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const gives = PIECE_VALUE[m.piece] - (m.captured ? PIECE_VALUE[m.captured] : 0) >= 2 && c.isAttacked(m.to, c.turn());
  return (gives ? 2 : 0) + (!m.captured && !m.san.includes('+') && !m.san.includes('#') ? 2 : 0);
}

async function onlyMove(fen: string, depth: number): Promise<{ uci: string; pv: string[]; cp: number } | null> {
  const { lines } = await engine.analyze(fen, { depth, multipv: 2 });
  const [a, b] = lines;
  if (!a?.pv[0] || !b) return null;
  const cp = scoreToCp(a.score);
  return cp >= WIN && scoreToCp(b.score) <= NOT_WIN ? { uci: a.pv[0], pv: a.pv, cp } : null;
}

/** Smallest depth from which the engine always picks this move. */
async function depthNeeded(fen: string, uci: string): Promise<number> {
  let need = PROBES[0]!;
  for (const d of PROBES) {
    const r = await engine.analyze(fen, { depth: d });
    if (r.lines[0]?.pv[0] !== uci) need = d + 1;
  }
  return need;
}

void (async () => {
  const out: object[] = [];
  const player = { ...opponentById('teodor'), depth: 5, width: 8, temp: 60, book: 6 };
  for (let g = 0; g < Number(process.argv[2] ?? 10); g++) {
    const c = new Chess();
    while (!c.isGameOver() && c.history().length < 120) {
      const last = c.history({ verbose: true }).at(-1);
      if (last && c.history().length >= 8 && c.moves().length > 4) {
        const fen = c.fen();
        const quick = await onlyMove(fen, 8);
        // Taking straight back is not a puzzle.
        if (quick && !(last.captured && quick.uci.slice(2, 4) === last.to)) {
          const sure = await onlyMove(fen, CHECK_DEPTH);
          if (sure && sure.uci === quick.uci) {
            const need = (await depthNeeded(fen, sure.uci)) + hidden(fen, sure.uci);
            out.push({ need, choices: c.moves().length, game: `${process.pid}-${g}`, fen, line: pvToSan(fen, sure.pv, 7), cp: sure.cp });
          }
        }
      }
      const uci = await chooseMove(engine, c.fen(), c.history(), player);
      if (!uci) break;
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
    process.stderr.write(`game ${g + 1}: ${out.length}\n`);
  }
  console.log(JSON.stringify(out));
  quitEngine();
})();
