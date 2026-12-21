import { parseBestMove, parseInfoLine, type AnalysisResult, type PvLine } from './uci';

/**
 * Promise-based client for Stockfish running in a Web Worker.
 * The single-threaded lite WASM build is itself a worker script, so we spawn it
 * directly. All requests are serialised through a queue so play, coaching and
 * review never interleave UCI commands.
 */

export const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`;

export interface AnalyzeOptions {
  depth?: number;
  movetime?: number;
  multipv?: number;
}

export interface PlayStrength {
  /** Stockfish "Skill Level" 0..20. Ignored when elo is set. */
  skill: number;
  /** When set, uses UCI_LimitStrength + UCI_Elo (1320..3190). */
  elo?: number;
}

type Job = () => Promise<void>;

export class EngineClient {
  private worker: Worker;
  private ready: Promise<void>;
  private listeners = new Set<(line: string) => void>();
  private queue: Promise<void> = Promise.resolve();

  constructor(url: string = ENGINE_URL) {
    this.worker = new Worker(url);
    this.worker.onmessage = (ev: MessageEvent) => {
      const line = typeof ev.data === 'string' ? ev.data : String(ev.data);
      for (const l of this.listeners) l(line);
    };
    this.ready = this.init();
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(pred: (line: string) => boolean, onLine?: (line: string) => void): Promise<string> {
    return new Promise((resolve) => {
      const fn = (line: string) => {
        onLine?.(line);
        if (pred(line)) {
          this.listeners.delete(fn);
          resolve(line);
        }
      };
      this.listeners.add(fn);
    });
  }

  private async init() {
    const ok = this.waitFor((l) => l === 'uciok');
    this.send('uci');
    await ok;
    this.send('setoption name Hash value 16');
    await this.isReady();
  }

  private async isReady() {
    const p = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await p;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    let result!: Promise<T>;
    const job: Job = async () => {
      await this.ready;
      result = fn();
      await result.catch(() => undefined);
    };
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined);
    return run.then(() => result);
  }

  private async setFullStrength() {
    this.send('setoption name UCI_LimitStrength value false');
    this.send('setoption name Skill Level value 20');
  }

  private go(fen: string, opts: AnalyzeOptions): Promise<AnalysisResult> {
    const lines = new Map<number, PvLine>();
    const done = this.waitFor(
      (l) => parseBestMove(l) !== undefined,
      (l) => {
        const info = parseInfoLine(l);
        if (info) lines.set(info.multipv, info);
      },
    );
    this.send(`position fen ${fen}`);
    const parts = ['go'];
    if (opts.depth) parts.push('depth', String(opts.depth));
    if (opts.movetime) parts.push('movetime', String(opts.movetime));
    this.send(parts.join(' '));
    return done.then((last) => ({
      lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv),
      bestmove: parseBestMove(last) ?? null,
    }));
  }

  /** Full-strength analysis (used by the coach and the review). */
  analyze(fen: string, opts: AnalyzeOptions = {}): Promise<AnalysisResult> {
    return this.enqueue(async () => {
      await this.setFullStrength();
      this.send(`setoption name MultiPV value ${opts.multipv ?? 1}`);
      await this.isReady();
      return this.go(fen, { depth: opts.depth ?? 12, movetime: opts.movetime });
    });
  }

  /** Picks a move for the opponent at the configured strength. */
  playMove(fen: string, strength: PlayStrength): Promise<string | null> {
    return this.enqueue(async () => {
      this.send('setoption name MultiPV value 1');
      if (strength.elo) {
        this.send('setoption name UCI_LimitStrength value true');
        this.send(`setoption name UCI_Elo value ${Math.round(strength.elo)}`);
        this.send('setoption name Skill Level value 20');
      } else {
        this.send('setoption name UCI_LimitStrength value false');
        this.send(`setoption name Skill Level value ${Math.round(strength.skill)}`);
      }
      await this.isReady();
      const depth = strength.elo ? 12 : Math.min(4 + strength.skill, 16);
      const res = await this.go(fen, { depth, movetime: 1500 });
      return res.bestmove;
    });
  }

  newGame() {
    void this.enqueue(async () => {
      this.send('ucinewgame');
      await this.isReady();
    });
  }

  terminate() {
    this.worker.terminate();
  }
}

let shared: EngineClient | null = null;
export function getEngine(): EngineClient {
  if (!shared) shared = new EngineClient();
  return shared;
}
