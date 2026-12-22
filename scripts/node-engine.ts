/** Stockfish as a child process, with the two calls the opponents need. Used by the scripts in this folder. */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { parseBestMove, parseInfoLine, type AnalysisResult, type PvLine } from '../src/engine/uci';

const proc = spawn('node', [join(process.cwd(), 'node_modules/stockfish/bin/stockfish-19-lite-single.js')]);
let onLine: (l: string) => void = () => {};
let buf = '';
proc.stdout.on('data', (d) => {
  buf += d;
  const lines = buf.split('\n');
  buf = lines.pop() ?? '';
  for (const l of lines) onLine(l.trim());
});
const send = (s: string) => proc.stdin.write(`${s}\n`);
function go(fen: string, cmd: string): Promise<AnalysisResult> {
  const pv = new Map<number, PvLine>();
  return new Promise((resolve) => {
    onLine = (l) => {
      const info = parseInfoLine(l);
      if (info) pv.set(info.multipv, info);
      const best = parseBestMove(l);
      if (best !== undefined) resolve({ lines: [...pv.values()].sort((a, b) => a.multipv - b.multipv), bestmove: best });
    };
    send(`position fen ${fen}`);
    send(cmd);
  });
}
export const engine = {
  analyze(fen: string, o: { depth?: number; multipv?: number } = {}) {
    send('setoption name UCI_LimitStrength value false');
    send('setoption name Skill Level value 20');
    send(`setoption name MultiPV value ${o.multipv ?? 1}`);
    return go(fen, `go depth ${o.depth ?? 12}`);
  },
  async playMove(fen: string, s: { skill: number; elo?: number }) {
    send('setoption name MultiPV value 1');
    send(`setoption name UCI_LimitStrength value ${s.elo ? 'true' : 'false'}`);
    if (s.elo) send(`setoption name UCI_Elo value ${s.elo}`);
    return (await go(fen, `go depth ${s.elo ? 12 : 16} movetime 1500`)).bestmove;
  },
};

export const quitEngine = () => proc.kill();
