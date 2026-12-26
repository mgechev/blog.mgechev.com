/**
 * In-browser VoiceLock-PIT-Pro v2 INT8 ONNX engine (`voicelock_pit_int8.onnx`, 8.28 MB)
 * for Live Microphone voice separation with headphones directly in the browser.
 */

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.min.js';
const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';

export const MODEL_SR = 16000;
export const WIN_SAMPLES = 25600; // 1.60 s
export const HOP_SAMPLES = 5120;  // 320 ms
const N_FFT = 512;
const STFT_HOP = 128;
const N_BINS = 257;
const N_FRAMES = 201;

// Precompute periodic Hann window & twiddle tables for radix-2 512-pt FFT.
const HANN = new Float32Array(N_FFT);
for (let i = 0; i < N_FFT; i++) {
  HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT);
}

const BIT_REV = new Uint16Array(N_FFT);
for (let i = 0; i < N_FFT; i++) {
  let x = i;
  let r = 0;
  for (let b = 0; b < 9; b++) {
    r = (r << 1) | (x & 1);
    x >>= 1;
  }
  BIT_REV[i] = r;
}

function fftInPlace(re, im, inverse) {
  for (let i = 0; i < N_FFT; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= N_FFT; size <<= 1) {
    const half = size >> 1;
    const step = (sign * 2 * Math.PI) / size;
    const wReStep = Math.cos(step);
    const wImStep = Math.sin(step);
    for (let i = 0; i < N_FFT; i += size) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const u = i + j;
        const v = u + half;
        const tRe = re[v] * wRe - im[v] * wIm;
        const tIm = re[v] * wIm + im[v] * wRe;
        re[v] = re[u] - tRe;
        im[v] = im[u] - tIm;
        re[u] += tRe;
        im[u] += tIm;
        const nwRe = wRe * wReStep - wIm * wImStep;
        wIm = wRe * wImStep + wIm * wReStep;
        wRe = nwRe;
      }
    }
  }
  if (inverse) {
    const inv = 1 / N_FFT;
    for (let i = 0; i < N_FFT; i++) {
      re[i] *= inv;
      im[i] *= inv;
    }
  }
}

function stftReflect(signal) {
  const pad = N_FFT >> 1;
  const total = signal.length + 2 * pad;
  const padded = new Float32Array(total);
  for (let i = 0; i < pad; i++) padded[i] = signal[Math.min(pad - i, signal.length - 1)];
  padded.set(signal, pad);
  for (let i = 0; i < pad; i++) padded[pad + signal.length + i] = signal[Math.max(0, signal.length - 2 - i)];

  const spec = new Float32Array(2 * N_BINS * N_FRAMES);
  const re = new Float32Array(N_FFT);
  const im = new Float32Array(N_FFT);
  const plane = N_BINS * N_FRAMES;

  for (let t = 0; t < N_FRAMES; t++) {
    const start = t * STFT_HOP;
    for (let i = 0; i < N_FFT; i++) {
      re[i] = padded[start + i] * HANN[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let f = 0; f < N_BINS; f++) {
      spec[f * N_FRAMES + t] = re[f];
      spec[plane + f * N_FRAMES + t] = im[f];
    }
  }
  return spec;
}

function istftReflect(spec, outLen) {
  const pad = N_FFT >> 1;
  const total = (N_FRAMES - 1) * STFT_HOP + N_FFT;
  const acc = new Float32Array(total);
  const norm = new Float32Array(total);
  const re = new Float32Array(N_FFT);
  const im = new Float32Array(N_FFT);
  const plane = N_BINS * N_FRAMES;

  for (let t = 0; t < N_FRAMES; t++) {
    for (let f = 0; f < N_BINS; f++) {
      re[f] = spec[f * N_FRAMES + t];
      im[f] = f === 0 || f === N_BINS - 1 ? 0 : spec[plane + f * N_FRAMES + t];
    }
    for (let f = 1; f < N_BINS - 1; f++) {
      re[N_FFT - f] = re[f];
      im[N_FFT - f] = -im[f];
    }
    fftInPlace(re, im, true);
    const start = t * STFT_HOP;
    for (let i = 0; i < N_FFT; i++) {
      const w = HANN[i];
      acc[start + i] += re[i] * w;
      norm[start + i] += w * w;
    }
  }
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = pad + i;
    out[i] = norm[idx] > 1e-8 ? acc[idx] / norm[idx] : 0;
  }
  return out;
}

let ortPromise = null;
function loadOrt() {
  if (window.ort) return Promise.resolve(window.ort);
  if (ortPromise) return ortPromise;
  ortPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = ORT_CDN;
    s.async = true;
    s.onload = () => {
      if (!window.ort) return reject(new Error('onnxruntime-web failed to load'));
      window.ort.env.wasm.wasmPaths = ORT_WASM_DIR;
      window.ort.env.wasm.numThreads = 1;
      resolve(window.ort);
    };
    s.onerror = () => reject(new Error('Could not load onnxruntime-web from CDN'));
    document.head.appendChild(s);
  });
  return ortPromise;
}

export class BrowserHearUsEngine {
  constructor(assetBase) {
    this.assetBase = assetBase;
    this.session = null;
    this.loading = null;
  }

  async ensureLoaded(onProgress) {
    if (this.session) return this.session;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      onProgress?.('Loading ONNX runtime…');
      const ort = await loadOrt();
      onProgress?.('Loading 8.3 MB INT8 model…');
      this.session = await ort.InferenceSession.create(`${this.assetBase}/voicelock_pit_int8.onnx`, {
        executionProviders: ['wasm'],
      });
      return this.session;
    })();
    return this.loading;
  }

  async separateWindow(win16k) {
    const session = await this.ensureLoaded();
    const spec = stftReflect(win16k);
    const input = new window.ort.Tensor('float32', spec, [1, 2, N_BINS, N_FRAMES]);
    const t0 = performance.now();
    const out = await session.run({ mix_spec: input });
    const ms = performance.now() - t0;
    const stem0 = istftReflect(out.stem0_spec.data, WIN_SAMPLES);
    const stem1 = istftReflect(out.stem1_spec.data, WIN_SAMPLES);
    return { stems: [stem0, stem1], latencyMs: ms };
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
