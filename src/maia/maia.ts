/**
 * Maia-2 client: downloads the model and the ONNX Runtime WASM once into Cache Storage
 * (so Maia works offline afterwards), runs inference in a Web Worker, and turns the output
 * into human move probabilities. Maia never judges moves: Stockfish stays the source of truth.
 */
import { BOARD_SIZE, decode, eloCategory, encodeFen, type MaiaPrediction } from './encode';

import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

const BASE = import.meta.env.BASE_URL;
/** The ONNX Runtime WASM (emitted by Vite as a hashed asset) and the model. */
export const MAIA_FILES = [ortWasmUrl, `${BASE}maia/maia2-rapid.onnx`] as const;
export const MAIA_CACHE = 'maia2-rapid-v1';
/** Approximate download, for the UI. */
export const MAIA_DOWNLOAD_MB = 57;

export type MaiaStatus = 'unsupported' | 'missing' | 'downloaded';

export async function maiaStatus(): Promise<MaiaStatus> {
  if (typeof caches === 'undefined' || typeof Worker === 'undefined') return 'unsupported';
  const cache = await caches.open(MAIA_CACHE);
  const hits = await Promise.all(MAIA_FILES.map((u) => cache.match(u)));
  return hits.every(Boolean) ? 'downloaded' : 'missing';
}

/** Downloads both files with progress (0..1) and stores them for offline use. */
export async function downloadMaia(onProgress?: (fraction: number) => void): Promise<void> {
  const cache = await caches.open(MAIA_CACHE);
  const sizes = [15_000_000, 42_600_000];
  const done = [0, 0];
  const report = () => onProgress?.(Math.min(1, (done[0]! + done[1]!) / (sizes[0]! + sizes[1]!)));
  await Promise.all(
    MAIA_FILES.map(async (url, i) => {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
      const total = Number(res.headers.get('content-length')) || sizes[i]!;
      sizes[i] = total;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        chunks.push(value);
        done[i]! += value.length;
        report();
      }
      const blob = new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') ?? 'application/octet-stream' });
      await cache.put(url, new Response(blob, { headers: { 'content-type': blob.type, 'content-length': String(blob.size) } }));
    }),
  );
  onProgress?.(1);
}

export async function removeMaia(): Promise<void> {
  disposeMaia();
  await caches.delete(MAIA_CACHE);
}

// ---- Worker client -------------------------------------------------------------------------

type Pending = { resolve: (r: { policy: Float32Array; value: Float32Array }) => void; reject: (e: Error) => void };

class MaiaClient {
  private worker: Worker;
  private ready: Promise<void>;
  private pending = new Map<number, Pending>();
  private nextId = 1;

  constructor(wasm: ArrayBuffer, model: ArrayBuffer) {
    this.worker = new Worker(new URL('./maia.worker.ts', import.meta.url), { type: 'module' });
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = (ev: MessageEvent) => {
        const d = ev.data as { type: string; id?: number; message?: string; policy?: Float32Array; value?: Float32Array };
        if (d.type === 'ready') resolve();
        else if (d.type === 'result') {
          this.pending.get(d.id!)?.resolve({ policy: d.policy!, value: d.value! });
          this.pending.delete(d.id!);
        } else if (d.type === 'error') {
          const err = new Error(d.message);
          if (d.id !== undefined) {
            this.pending.get(d.id)?.reject(err);
            this.pending.delete(d.id);
          } else reject(err);
        }
      };
      this.worker.onerror = (e) => reject(new Error(e.message || 'Maia worker failed'));
    });
    this.worker.postMessage({ type: 'init', wasm, model }, [wasm, model]);
  }

  async predictMany(items: { fen: string; eloSelf: number; eloOppo: number }[]): Promise<MaiaPrediction[]> {
    await this.ready;
    if (!items.length) return [];
    const encs = items.map((it) => encodeFen(it.fen));
    const boards = new Float32Array(BOARD_SIZE * items.length);
    encs.forEach((e, i) => boards.set(e.board, i * BOARD_SIZE));
    const id = this.nextId++;
    const out = await new Promise<{ policy: Float32Array; value: Float32Array }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage(
        { type: 'run', id, boards, eloSelf: items.map((i) => eloCategory(i.eloSelf)), eloOppo: items.map((i) => eloCategory(i.eloOppo)) },
        [boards.buffer],
      );
    });
    const n = MAIA_POLICY;
    return encs.map((e, i) => (e.legal.length ? decode(e, out.policy.subarray(i * n, (i + 1) * n), out.value[i]!) : { moves: [], winWhite: 0.5 }));
  }

  dispose() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('Maia stopped'));
    this.pending.clear();
  }
}

const MAIA_POLICY = 1880;
let client: Promise<MaiaClient> | null = null;

/** Loads Maia from the cache (throws if it hasn't been downloaded). */
export function getMaia(): Promise<MaiaClient> {
  if (!client) {
    client = (async () => {
      const cache = await caches.open(MAIA_CACHE);
      const [wasm, model] = await Promise.all(
        MAIA_FILES.map(async (u) => {
          const r = await cache.match(u);
          if (!r) throw new Error('Maia is not downloaded yet. Download it in Settings.');
          return r.arrayBuffer();
        }),
      );
      return new MaiaClient(wasm!, model!);
    })();
    client.catch(() => {
      client = null;
    });
  }
  return client;
}

export function disposeMaia() {
  void client?.then((c) => c.dispose()).catch(() => undefined);
  client = null;
}

export async function predict(fen: string, eloSelf: number, eloOppo: number): Promise<MaiaPrediction> {
  const [p] = await (await getMaia()).predictMany([{ fen, eloSelf, eloOppo }]);
  return p!;
}
