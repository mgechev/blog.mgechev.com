/**
 * In-browser VoiceLock-PIT-Pro v2 INT8 ONNX engine (`voicelock_pit_int8.onnx`, 8.28 MB)
 * for separating both pre-recorded demo clips and Live Microphone audio locally in the browser.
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

/**
 * Low-band energy ratio (~90-220 Hz vs ~220-750 Hz) to reliably put the deeper
 * (male) speaker in Track 1 and the higher (female) speaker in Track 2 on window 0.
 */
function lowBandRatio(spec) {
  const plane = N_BINS * N_FRAMES;
  let lowE = 0;
  let midE = 0;
  // Bin spacing = 16000 / 512 = 31.25 Hz
  // Bins 3..7 => 94..219 Hz (male f0), Bins 8..24 => 250..750 Hz
  for (let f = 3; f <= 24; f++) {
    let e = 0;
    const row = f * N_FRAMES;
    for (let t = 0; t < N_FRAMES; t++) {
      const r = spec[row + t];
      const im = spec[plane + row + t];
      e += r * r + im * im;
    }
    if (f <= 7) lowE += e;
    else midE += e;
  }
  return lowE / (lowE + midE + 1e-12);
}

export function isOnnxSupported() {
  return (
    typeof WebAssembly === 'object' &&
    typeof WebAssembly.instantiate === 'function' &&
    typeof Float32Array === 'function'
  );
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
    if (!isOnnxSupported()) {
      throw new Error('WebAssembly is not supported on this device');
    }
    if (this.session) return this.session;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        onProgress?.('Loading ONNX runtime...');
        const ort = await loadOrt();
        onProgress?.('Loading 8.3 MB model...');
        this.session = await ort.InferenceSession.create(`${this.assetBase}/voicelock_pit_int8.onnx`, {
          executionProviders: ['wasm'],
        });
        return this.session;
      } catch (err) {
        this.loading = null;
        throw err;
      }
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
    const s0Data = out.stem0_spec.data;
    const s1Data = out.stem1_spec.data;
    const stem0 = istftReflect(s0Data, WIN_SAMPLES);
    const stem1 = istftReflect(s1Data, WIN_SAMPLES);
    return { stems: [stem0, stem1], specs: [s0Data, s1Data], latencyMs: ms };
  }

  /**
   * Separate an entire 16 kHz mono clip in overlapping 1.60 s windows with
   * smooth raised-cosine crossfading and overlap-correlation speaker tracking.
   */
  async separateClip(mix16k, onProgress) {
    await this.ensureLoaded(onProgress);
    const totalLen = mix16k.length;
    const overlap = 6400; // 0.40 s crossfade overlap
    const step = WIN_SAMPLES - overlap; // 1.20 s step (~8 windows for 10 s clip)

    const starts = [];
    for (let st = 0; st + WIN_SAMPLES <= totalLen; st += step) {
      starts.push(st);
    }
    if (starts.length === 0) {
      starts.push(0);
    } else if (starts[starts.length - 1] + WIN_SAMPLES < totalLen) {
      starts.push(Math.max(0, totalLen - WIN_SAMPLES));
    }

    const out1 = new Float32Array(totalLen);
    const out2 = new Float32Array(totalLen);
    const wSum = new Float32Array(totalLen);
    const winCopy = new Float32Array(WIN_SAMPLES);
    let totalMs = 0;

    for (let wIdx = 0; wIdx < starts.length; wIdx++) {
      const st = starts[wIdx];
      onProgress?.(`Running ONNX (${wIdx + 1}/${starts.length})...`);
      // Yield a tick so browser UI and live audio stay responsive
      await new Promise((r) => setTimeout(r, 0));

      winCopy.fill(0);
      const copyLen = Math.min(WIN_SAMPLES, totalLen - st);
      winCopy.set(mix16k.subarray(st, st + copyLen), 0);

      const { stems, specs, latencyMs } = await this.separateWindow(winCopy);
      totalMs += latencyMs;

      let a = stems[0];
      let b = stems[1];

      if (wIdx === 0) {
        // Put deeper voice (male) in Track 1 and higher voice (female) in Track 2
        if (lowBandRatio(specs[1]) > lowBandRatio(specs[0])) {
          a = stems[1];
          b = stems[0];
        }
      } else {
        // Align speaker identity across the overlap region with previously written audio
        let corrDirect = 0;
        let corrSwap = 0;
        const prevEnd = starts[wIdx - 1] + WIN_SAMPLES;
        const ovLen = Math.max(0, Math.min(prevEnd - st, copyLen));
        for (let i = 0; i < ovLen; i++) {
          const w = wSum[st + i];
          if (w <= 1e-6) continue;
          const p1 = out1[st + i] / w;
          const p2 = out2[st + i] / w;
          corrDirect += p1 * a[i] + p2 * b[i];
          corrSwap += p1 * b[i] + p2 * a[i];
        }
        if (corrSwap > corrDirect) {
          const tmp = a;
          a = b;
          b = tmp;
        }
      }

      // Smooth raised-cosine edges over overlap regions, flat 1.0 in interior
      const fadeInLen = wIdx === 0 ? 0 : Math.min(overlap, Math.max(0, starts[wIdx - 1] + WIN_SAMPLES - st));
      const fadeOutLen =
        wIdx === starts.length - 1 ? 0 : Math.min(overlap, Math.max(0, st + WIN_SAMPLES - starts[wIdx + 1]));

      for (let i = 0; i < copyLen; i++) {
        let w = 1.0;
        if (fadeInLen > 0 && i < fadeInLen) {
          w *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeInLen);
        }
        if (fadeOutLen > 0 && i >= copyLen - fadeOutLen) {
          const j = copyLen - 1 - i;
          w *= 0.5 - 0.5 * Math.cos((Math.PI * j) / fadeOutLen);
        }
        out1[st + i] += a[i] * w;
        out2[st + i] += b[i] * w;
        wSum[st + i] += w;
      }
    }

    // Normalize overlap-add weights and match gentle listening gain without clipping
    let peak = 1e-6;
    for (let i = 0; i < totalLen; i++) {
      const denom = wSum[i] > 1e-6 ? wSum[i] : 1;
      out1[i] /= denom;
      out2[i] /= denom;
      const p1 = Math.abs(out1[i]);
      const p2 = Math.abs(out2[i]);
      if (p1 > peak) peak = p1;
      if (p2 > peak) peak = p2;
    }
    const scale = Math.min(1.25, 0.92 / peak);
    for (let i = 0; i < totalLen; i++) {
      out1[i] = Math.max(-0.98, Math.min(0.98, out1[i] * scale));
      out2[i] = Math.max(-0.98, Math.min(0.98, out2[i] * scale));
    }

    return {
      stems: [out1, out2],
      avgWindowMs: totalMs / starts.length,
      totalMs,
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
