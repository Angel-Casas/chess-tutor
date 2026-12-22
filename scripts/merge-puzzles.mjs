// node scripts/merge-puzzles.mjs part1.json part2.json ...  → src/data/puzzles.json
// Sorts all puzzles by difficulty and splits them evenly over the five levels, at most two per game.
import { readFileSync, writeFileSync } from 'node:fs';

const LEVELS = ['apprentice', 'amateur', 'regular', 'expert', 'grandmaster'];
const PER_LEVEL = 30;
const perGame = new Map();
const seen = new Set();
const all = process.argv
  .slice(2)
  .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')))
  .filter((p) => {
    const board = p.fen.split(' ')[0];
    const n = perGame.get(p.game) ?? 0;
    if (seen.has(board) || n >= 2) return false;
    seen.add(board);
    perGame.set(p.game, n + 1);
    return true;
  })
  // More legal moves means more to choose from.
  .sort((a, b) => a.need - b.need || a.choices - b.choices);
const size = Math.min(PER_LEVEL, Math.floor(all.length / LEVELS.length));
const step = all.length / LEVELS.length;
const out = LEVELS.flatMap((skill, i) => all.slice(Math.round(i * step), Math.round(i * step) + size).map(({ fen, line, cp }) => ({ skill, fen, line, cp })));
writeFileSync('src/data/puzzles.json', `[\n${out.map((p) => '  ' + JSON.stringify(p)).join(',\n')}\n]\n`);
console.log(`${out.length} puzzles, difficulty ${all[0]?.need} to ${all.at(-1)?.need}`);
