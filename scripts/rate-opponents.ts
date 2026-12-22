/**
 * Rates the opponents by playing matches between them and against Stockfish's UCI_Elo levels.
 *
 *   npx rolldown scripts/rate-opponents.ts --platform node --format cjs --file /tmp/rate.cjs
 *   node /tmp/rate.cjs rafa sf1320 20     # opponent id or sf<elo>, then the number of games
 */
import { Chess } from 'chess.js';
import { scoreToCp } from '../src/engine/uci';
import { chooseMove, OPPONENTS, type Opponent } from '../src/opponents/opponents';
import { engine, quitEngine } from './node-engine';

type Side = { name: string; play: (c: Chess) => Promise<string | null> };
function side(spec: string): Side {
  if (spec.startsWith('sf')) return { name: spec, play: (c) => engine.playMove(c.fen(), { skill: 20, elo: Number(spec.slice(2)) }) };
  // "rafa:temp=90,depth=5" tries other numbers.
  const [id, over] = spec.split(':');
  const o: Opponent = { ...OPPONENTS.find((x) => x.id === id)! };
  for (const kv of over?.split(',') ?? []) Object.assign(o, { [kv.split('=')[0]!]: Number(kv.split('=')[1]) });
  return { name: spec, play: (c) => chooseMove(engine, c.fen(), c.history(), o) };
}
async function game(w: Side, b: Side): Promise<number> {
  const c = new Chess();
  while (!c.isGameOver() && c.history().length < 200) {
    const uci = await (c.turn() === 'w' ? w : b).play(c);
    if (!uci) break;
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }
  if (c.isCheckmate()) return c.turn() === 'w' ? 0 : 1;
  if (c.isGameOver()) return 0.5;
  const r = await engine.analyze(c.fen(), { depth: 12 });
  const cp = r.lines[0] ? scoreToCp(r.lines[0].score) * (c.turn() === 'w' ? 1 : -1) : 0;
  return cp > 300 ? 1 : cp < -300 ? 0 : 0.5;
}
void (async () => {
  const [, , sa, sb, n = '20'] = process.argv;
  const a = side(sa!);
  const b = side(sb!);
  let score = 0;
  const total = Number(n);
  for (let i = 0; i < total; i++) score += i % 2 ? 1 - (await game(b, a)) : await game(a, b);
  const s = Math.max(0.5, Math.min(total - 0.5, score)) / total;
  console.log(`${a.name} ${score}/${total} ${b.name}  →  ${Math.round(400 * Math.log10(s / (1 - s)))} Elo`);
  quitEngine();
})();
