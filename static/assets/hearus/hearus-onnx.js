/**
 * Non-blocking Web Worker client for VoiceLock-PIT-Pro v2 INT8 ONNX (`voicelock_pit_int8.onnx`).
 * All WASM inference runs inside `hearus-onnx-worker.js` so the main UI thread never freezes
 * on mobile Safari or desktop browsers.
 */

export const MODEL_SR = 16000;
export const WIN_SAMPLES = 25600; // 1.60 s
export const HOP_SAMPLES = 5120;  // 320 ms

export function isOnnxSupported() {
  return (
    typeof Worker === 'function' &&
    typeof WebAssembly === 'object' &&
    typeof WebAssembly.instantiate === 'function' &&
    typeof Float32Array === 'function'
  );
}

export class BrowserHearUsEngine {
  constructor(assetBase) {
    this.assetBase = assetBase;
    this.worker = null;
    this.ready = false;
    this.nextJobId = 1;
    this.pending = new Map();
    this.modelUrl = new URL(`${assetBase}/voicelock_pit_int8.onnx`, window.location.href).href;
    this.workerUrl = new URL(`${assetBase}/hearus-onnx-worker.js?rev=2`, window.location.href).href;
  }

  _ensureWorker() {
    if (!isOnnxSupported()) {
      throw new Error('Web Workers / WebAssembly not supported on this device');
    }
    if (this.worker) return this.worker;

    const w = new Worker(this.workerUrl);
    w.onmessage = (ev) => {
      const msg = ev.data;
      const entry = this.pending.get(msg.jobId);
      if (!entry) return;
      if (msg.type === 'progress') {
        entry.onProgress?.(msg.message);
        return;
      }
      this.pending.delete(msg.jobId);
      clearTimeout(entry.timer);
      if (msg.type === 'error') {
        entry.reject(new Error(msg.message || 'ONNX worker failed'));
      } else {
        entry.resolve(msg);
      }
    };
    w.onerror = (err) => {
      const e = new Error(err?.message || 'ONNX worker crashed');
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(e);
      }
      this.pending.clear();
      this.worker = null;
      this.ready = false;
    };
    this.worker = w;
    return w;
  }

  _call(payload, transfer, onProgress, timeoutMs = 45000) {
    const w = this._ensureWorker();
    const id = this.nextJobId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        try {
          w.terminate();
        } catch {
          // ignore
        }
        this.worker = null;
        this.ready = false;
        reject(new Error('ONNX worker timed out'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, onProgress, timer });
      w.postMessage({ ...payload, id, modelUrl: this.modelUrl }, transfer);
    });
  }

  async ensureLoaded(onProgress) {
    if (this.ready && this.worker) return;
    await this._call({ cmd: 'init' }, [], onProgress, 12000);
    this.ready = true;
  }

  async separateWindow(win16k) {
    const copy = new Float32Array(win16k);
    const res = await this._call({ cmd: 'window', win16k: copy }, [copy.buffer], null, 12000);
    this.ready = true;
    return { stems: [res.stem0, res.stem1], latencyMs: res.latencyMs };
  }

  async separateClip(mix16k, onProgress) {
    await this.ensureLoaded(onProgress);
    const copy = new Float32Array(mix16k);
    const res = await this._call({ cmd: 'clip', mix16k: copy }, [copy.buffer], onProgress, 30000);
    this.ready = true;
    return {
      stems: [res.stem0, res.stem1],
      avgWindowMs: res.avgWindowMs,
      totalMs: res.totalMs,
    };
  }
}

export function downsampleTo16k(input, srcRate) {
  if (Math.abs(srcRate - MODEL_SR) < 1) return input;
  const ratio = srcRate / MODEL_SR;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const f = pos - i0;
    out[i] = input[i0] + f * (input[i1] - input[i0]);
  }
  return out;
}
