/**
 * Dedicated Web Worker for VoiceLock-PIT-Pro v2 INT8 ONNX inference (`voicelock_pit_int8.onnx`).
 * Keeps all STFT/iSTFT and WASM neural-network execution completely off the main UI thread
 * so scrolling, tapping, and audio playback remain 60fps responsive on mobile Safari and desktop.
 */

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort.wasm.min.js';
const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/';

const WIN_SAMPLES = 25600; // 1.60 s @ 16 kHz
const N_FFT = 512;
const STFT_HOP = 128;
const N_BINS = 257;
const N_FRAMES = 201;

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
 * Strict male fundamental band ratio: bins 3..5 (~94-156 Hz) vs bins 3..18 (~94-563 Hz)
 * averaged across the entire stitched clip so Speaker 1 is always Male and Speaker 2 is always Female.
 */
function maleBandRatioWav(wav) {
  const re = new Float32Array(N_FFT);
  const im = new Float32Array(N_FFT);
  let lowE = 0;
  let totalE = 0;
  const stride = 512; // fast non-overlapping sweep across full clip
  for (let start = 0; start + N_FFT <= wav.length; start += stride) {
    for (let i = 0; i < N_FFT; i++) {
      re[i] = wav[start + i] * HANN[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let f = 3; f <= 18; f++) {
      const e = re[f] * re[f] + im[f] * im[f];
      if (f <= 5) lowE += e;
      totalE += e;
    }
  }
  return lowE / (totalE + 1e-12);
}

let ortLoaded = false;
let session = null;

async function ensureSession(modelUrl, jobId) {
  if (session) return session;
  if (!ortLoaded) {
    self.postMessage({ type: 'progress', jobId, message: 'Loading ONNX runtime...' });
    importScripts(ORT_CDN);
    if (!self.ort) throw new Error('onnxruntime-web failed to load in worker');
    self.ort.env.wasm.wasmPaths = ORT_WASM_DIR;
    self.ort.env.wasm.numThreads = 1;
    self.ort.env.wasm.simd = true;
    self.ort.env.wasm.proxy = false;
    ortLoaded = true;
  }
  self.postMessage({ type: 'progress', jobId, message: 'Loading 8.3 MB model...' });
  const res = await fetch(modelUrl);
  if (!res.ok) throw new Error(`Model fetch failed (${res.status})`);
  const modelBytes = new Uint8Array(await res.arrayBuffer());
  self.postMessage({ type: 'progress', jobId, message: 'Initializing model...' });
  session = await self.ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
  });
  return session;
}

async function runWindow(win16k) {
  const spec = stftReflect(win16k);
  const input = new self.ort.Tensor('float32', spec, [1, 2, N_BINS, N_FRAMES]);
  const t0 = performance.now();
  const out = await session.run({ mix_spec: input });
  const latencyMs = performance.now() - t0;
  const s0Data = out.stem0_spec.data;
  const s1Data = out.stem1_spec.data;
  const stem0 = istftReflect(s0Data, WIN_SAMPLES);
  const stem1 = istftReflect(s1Data, WIN_SAMPLES);
  return { stems: [stem0, stem1], specs: [s0Data, s1Data], latencyMs };
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  const { id: jobId, cmd } = msg;
  try {
    await ensureSession(msg.modelUrl, jobId);

    if (cmd === 'init') {
      self.postMessage({ type: 'done', jobId });
      return;
    }

    if (cmd === 'window') {
      const { stems, latencyMs } = await runWindow(msg.win16k);
      self.postMessage(
        { type: 'done', jobId, stem0: stems[0], stem1: stems[1], latencyMs },
        [stems[0].buffer, stems[1].buffer],
      );
      return;
    }

    if (cmd === 'clip') {
      const mix16k = msg.mix16k;
      const totalLen = mix16k.length;
      const overlap = 6400; // 0.40 s crossfade overlap
      const step = WIN_SAMPLES - overlap; // 1.20 s step (8 windows for 10 s clip)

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
        self.postMessage({
          type: 'progress',
          jobId,
          message: `Running ONNX (${wIdx + 1}/${starts.length})...`,
        });

        winCopy.fill(0);
        const copyLen = Math.min(WIN_SAMPLES, totalLen - st);
        winCopy.set(mix16k.subarray(st, st + copyLen), 0);

        const { stems, specs, latencyMs } = await runWindow(winCopy);
        totalMs += latencyMs;

        let a = stems[0];
        let b = stems[1];

        if (wIdx > 0) {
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

      // Assign Track 1 = Male (deeper fundamental 94-156 Hz), Track 2 = Female
      let final1 = out1;
      let final2 = out2;
      if (maleBandRatioWav(out2) > maleBandRatioWav(out1)) {
        final1 = out2;
        final2 = out1;
      }

      self.postMessage(
        {
          type: 'done',
          jobId,
          stem0: final1,
          stem1: final2,
          avgWindowMs: totalMs / starts.length,
          totalMs,
        },
        [final1.buffer, final2.buffer],
      );
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      jobId,
      message: err?.message || String(err),
    });
  }
};
