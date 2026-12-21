/// <reference lib="webworker" />
/**
 * Runs Maia-2 with ONNX Runtime Web (WASM, single thread: no COOP/COEP headers needed).
 * The main thread passes the WASM binary and the model bytes from its cache, so nothing here
 * touches the network.
 */
import * as ort from 'onnxruntime-web/wasm';

type InitMsg = { type: 'init'; wasm: ArrayBuffer; model: ArrayBuffer };
type RunMsg = { type: 'run'; id: number; boards: Float32Array; eloSelf: number[]; eloOppo: number[] };

let session: ort.InferenceSession | null = null;

self.onmessage = async (ev: MessageEvent<InitMsg | RunMsg>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      ort.env.wasm.wasmBinary = msg.wasm;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      session = await ort.InferenceSession.create(new Uint8Array(msg.model), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      self.postMessage({ type: 'ready' });
      return;
    }
    if (!session) throw new Error('Maia is not loaded');
    const n = msg.eloSelf.length;
    const out = await session.run({
      boards: new ort.Tensor('float32', msg.boards, [n, 18, 8, 8]),
      elo_self: new ort.Tensor('int64', BigInt64Array.from(msg.eloSelf.map(BigInt)), [n]),
      elo_oppo: new ort.Tensor('int64', BigInt64Array.from(msg.eloOppo.map(BigInt)), [n]),
    });
    const policy = out.policy!.data as Float32Array;
    const value = out.value!.data as Float32Array;
    self.postMessage({ type: 'result', id: msg.id, policy, value }, [policy.buffer, value.buffer]);
  } catch (e) {
    self.postMessage({ type: 'error', id: 'id' in msg ? msg.id : undefined, message: (e as Error).message });
  }
};
