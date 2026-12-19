/** In-browser ONNX Runtime Web engine running Basic Pitch (225 KB) + guitar-ml 2D Harmonic-Axial INT8 (23.8 MB). */

import { decodeBeamAndStabilize } from './beam_decoder.js?rev=5';

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.min.js';
const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
const BP_SR = 22050;
const BP_WIN = 43844;
const HCQT_SR = 25600;
const HCQT_WIN = 51200;
const NUM_FRAMES = 100;
const NUM_STRINGS = 6;
const NUM_PITCHES = 49;
const LIVE_TAIL_FRAMES = 16; // 320 ms tail for smooth beam & stabilizer continuity
const GUITAR_BP_OFFSET = 19; // A0 (MIDI 21) -> E2 (MIDI 40)

let ortLoadPromise = null;

function loadOrtRuntime() {
  if (window.ort) return Promise.resolve(window.ort);
  if (ortLoadPromise) return ortLoadPromise;
  ortLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = ORT_CDN;
    script.async = true;
    script.onload = () => {
      if (!window.ort) return reject(new Error('onnxruntime-web failed to initialize'));
      window.ort.env.wasm.wasmPaths = ORT_WASM_DIR;
      window.ort.env.wasm.numThreads = 1;
      resolve(window.ort);
    };
    script.onerror = () => reject(new Error('Could not load onnxruntime-web from CDN'));
    document.head.appendChild(script);
  });
  return ortLoadPromise;
}

/** Anti-aliased Hann-windowed sinc resampler (prevents high-frequency aliasing on 48k -> 22.05/25.6k downsampling). */
export function resampleLinear(input, srcRate, dstRate, targetLen = null) {
  const ratio = srcRate / dstRate;
  const outLen = targetLen ?? Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  const last = input.length - 1;
  if (last < 0) return out;

  // When downsampling significantly, apply a lightweight Hann-windowed sinc low-pass filter
  if (ratio > 1.05) {
    const cutoff = 0.92 / ratio;
    const halfSpan = Math.min(12, Math.max(6, Math.ceil(4 * ratio)));
    for (let i = 0; i < outLen; i++) {
      const center = i * ratio;
      const start = Math.max(0, Math.ceil(center - halfSpan));
      const end = Math.min(last, Math.floor(center + halfSpan));
      let acc = 0;
      let wSum = 0;
      for (let k = start; k <= end; k++) {
        const dx = k - center;
        const win = 0.5 * (1 + Math.cos((Math.PI * dx) / halfSpan));
        const x = Math.PI * cutoff * dx;
        const sinc = Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x;
        const w = win * sinc;
        acc += input[k] * w;
        wSum += w;
      }
      out[i] = wSum > 1e-8 ? acc / wSum : (input[Math.min(last, Math.round(center))] || 0);
    }
    return out;
  }

  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    if (idx >= last) { out[i] = input[last] || 0; continue; }
    const frac = pos - idx;
    out[i] = input[idx] * (1 - frac) + input[idx + 1] * frac;
  }
  return out;
}

/** Slice & align Basic Pitch [172, 88] notes+onsets into [100, 98] guitar features. */
function alignBasicPitch(notesData, onsetsData, srcFrames) {
  const out = new Float32Array(NUM_FRAMES * 98);
  for (let t = 0; t < NUM_FRAMES; t++) {
    const srcPos = (t / (NUM_FRAMES - 1)) * (srcFrames - 1);
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(srcFrames - 1, i0 + 1);
    const f = srcPos - i0;
    const dstBase = t * 98;
    const s0 = i0 * 88 + GUITAR_BP_OFFSET;
    const s1 = i1 * 88 + GUITAR_BP_OFFSET;
    for (let p = 0; p < NUM_PITCHES; p++) {
      out[dstBase + p] = notesData[s0 + p] * (1 - f) + notesData[s1 + p] * f;
      out[dstBase + NUM_PITCHES + p] = onsetsData[s0 + p] * (1 - f) + onsetsData[s1 + p] * f;
    }
  }
  return out;
}

/** Linear ramp weight (0.5 at window edges -> 1.0 in center) for seamless 50%-overlap logit blending. */
function buildWindowWeights(numFrames) {
  const w = new Float32Array(numFrames);
  const half = Math.floor(numFrames / 2);
  for (let i = 0; i < numFrames; i++) {
    const distEdge = Math.min(i, numFrames - 1 - i);
    w[i] = half > 1 ? 0.5 + 0.5 * Math.min(1, distEdge / (half - 1)) : 1.0;
  }
  return w;
}

export class BrowserGuitarEngine {
  constructor(assetBase) {
    this.assetBase = assetBase.replace(/\/$/, '');
    this.bpSess = null;
    this.modelSess = null;
    this.ort = null;
  }

  async ensureLoaded(onProgress) {
    if (this.bpSess && this.modelSess) return;
    onProgress?.('Loading ONNX Runtime Web (WASM)...');
    this.ort = await loadOrtRuntime();

    onProgress?.('Downloading Basic Pitch (225 KB) + guitar-ml INT8 (23.8 MB)...');
    const [bpBuf, modelBuf] = await Promise.all([
      fetch(`${this.assetBase}/basic_pitch.onnx`).then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch basic_pitch.onnx (${r.status})`);
        return r.arrayBuffer();
      }),
      fetch(`${this.assetBase}/guitar_v9_int8.onnx`).then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch guitar_v9_int8.onnx (${r.status})`);
        return r.arrayBuffer();
      }),
    ]);

    onProgress?.('Compiling WASM execution graphs...');
    const opts = { executionProviders: ['wasm'] };
    [this.bpSess, this.modelSess] = await Promise.all([
      this.ort.InferenceSession.create(new Uint8Array(bpBuf), opts),
      this.ort.InferenceSession.create(new Uint8Array(modelBuf), opts),
    ]);
  }

  /** Run raw Basic Pitch + Harmonic-Axial ONNX inference on one 2.0 s audio window -> raw logits. */
  async inferRawLogits(monoAudio, sampleRate) {
    const t0 = performance.now();
    const wav22k = resampleLinear(monoAudio, sampleRate, BP_SR, BP_WIN);
    const wav25k6 = resampleLinear(monoAudio, sampleRate, HCQT_SR, HCQT_WIN);

    const bpInput = new this.ort.Tensor('float32', wav22k, [1, BP_WIN, 1]);
    const bpOut = await this.bpSess.run({ 'serving_default_input_2:0': bpInput });
    const notesTensor = bpOut['StatefulPartitionedCall:1'];
    const onsetsTensor = bpOut['StatefulPartitionedCall:2'];
    const bpFeatures = alignBasicPitch(notesTensor.data, onsetsTensor.data, notesTensor.dims[1]);

    const modelOut = await this.modelSess.run({
      wav_25k6: new this.ort.Tensor('float32', wav25k6, [1, HCQT_WIN]),
      bp_features: new this.ort.Tensor('float32', bpFeatures, [1, NUM_FRAMES, 98]),
    });

    return {
      frameLogits: modelOut.frame_logits.data,
      onsetLogits: modelOut.onset_logits.data,
      offsetLogits: modelOut.offset_logits?.data ?? null,
      pitchLogits: modelOut.pitch_logits.data,
      ms: performance.now() - t0,
    };
  }

  /** Run live hop inference on a rolling 2.0 s buffer, decoding the 320 ms tail with persistent state. */
  async inferLiveHop(monoAudio, sampleRate, prevState = null) {
    const raw = await this.inferRawLogits(monoAudio, sampleRate);
    const startT = Math.max(0, NUM_FRAMES - LIVE_TAIL_FRAMES);
    const tailLen = NUM_FRAMES - startT;
    const frames = decodeBeamAndStabilize(
      raw.frameLogits.subarray(startT * NUM_STRINGS * 21),
      raw.onsetLogits.subarray(startT * NUM_STRINGS),
      raw.offsetLogits ? raw.offsetLogits.subarray(startT * NUM_STRINGS) : null,
      raw.pitchLogits.subarray(startT * NUM_PITCHES),
      tailLen,
      { prevState, minStableFrames: 2 },
    );
    // Use penultimate frame (20 ms lookahead) matching src/guitar_ml/live/engine.py
    const pick = Math.max(0, frames.length - 2);
    return { frame: frames[pick], frames, ms: raw.ms };
  }

  /** Backwards-compatible single-window decode helper. */
  async inferWindow(monoAudio, sampleRate, prevState = null) {
    const raw = await this.inferRawLogits(monoAudio, sampleRate);
    const frames = decodeBeamAndStabilize(
      raw.frameLogits,
      raw.onsetLogits,
      raw.offsetLogits,
      raw.pitchLogits,
      NUM_FRAMES,
      { prevState, minStableFrames: 6 },
    );
    return { frames, ms: raw.ms };
  }

  /** Analyze a demo clip with 50%-overlap ramp-blended 2.0 s windows and ONE continuous beam+stabilizer pass. */
  async analyzeClip(audioBuffer, onProgress) {
    const mono = audioBuffer.getChannelData(0);
    const sr = audioBuffer.sampleRate;
    const totalFrames = Math.max(NUM_FRAMES, Math.round(audioBuffer.duration * 50));
    const winSamples = Math.round(sr * 2.0);
    const strideFrames = NUM_FRAMES / 2; // 1.0 s stride (50% overlap)

    const starts = [];
    for (let s = 0; s <= Math.max(0, totalFrames - NUM_FRAMES); s += strideFrames) starts.push(s);
    if (starts[starts.length - 1] + NUM_FRAMES < totalFrames) {
      starts.push(Math.max(0, totalFrames - NUM_FRAMES));
    }

    const fSum = new Float32Array(totalFrames * NUM_STRINGS * 21);
    const onSum = new Float32Array(totalFrames * NUM_STRINGS);
    const offSum = new Float32Array(totalFrames * NUM_STRINGS);
    const pSum = new Float32Array(totalFrames * NUM_PITCHES);
    const wSum = new Float32Array(totalFrames);
    const winWeights = buildWindowWeights(NUM_FRAMES);
    let hasOffset = false;
    let totalMs = 0;

    for (let idx = 0; idx < starts.length; idx++) {
      onProgress?.(`Running browser ONNX inference (${idx + 1}/${starts.length})...`);
      const startFrame = starts[idx];
      const startSample = Math.round((startFrame / 50) * sr);
      const slice = new Float32Array(winSamples);
      const endSample = Math.min(mono.length, startSample + winSamples);
      if (startSample < mono.length) slice.set(mono.subarray(startSample, endSample));

      const raw = await this.inferRawLogits(slice, sr);
      totalMs += raw.ms;
      if (raw.offsetLogits) hasOffset = true;

      for (let t = 0; t < NUM_FRAMES; t++) {
        const gT = startFrame + t;
        if (gT >= totalFrames) break;
        const w = winWeights[t];
        wSum[gT] += w;
        const fSrc = t * NUM_STRINGS * 21;
        const fDst = gT * NUM_STRINGS * 21;
        for (let k = 0; k < NUM_STRINGS * 21; k++) fSum[fDst + k] += raw.frameLogits[fSrc + k] * w;
        const sSrc = t * NUM_STRINGS;
        const sDst = gT * NUM_STRINGS;
        for (let s = 0; s < NUM_STRINGS; s++) {
          onSum[sDst + s] += raw.onsetLogits[sSrc + s] * w;
          if (raw.offsetLogits) offSum[sDst + s] += raw.offsetLogits[sSrc + s] * w;
        }
        const pSrc = t * NUM_PITCHES;
        const pDst = gT * NUM_PITCHES;
        for (let p = 0; p < NUM_PITCHES; p++) pSum[pDst + p] += raw.pitchLogits[pSrc + p] * w;
      }
    }

    for (let t = 0; t < totalFrames; t++) {
      const inv = 1 / Math.max(wSum[t], 1e-6);
      const fOff = t * NUM_STRINGS * 21;
      for (let k = 0; k < NUM_STRINGS * 21; k++) fSum[fOff + k] *= inv;
      const sOff = t * NUM_STRINGS;
      for (let s = 0; s < NUM_STRINGS; s++) {
        onSum[sOff + s] *= inv;
        if (hasOffset) offSum[sOff + s] *= inv;
      }
      const pOff = t * NUM_PITCHES;
      for (let p = 0; p < NUM_PITCHES; p++) pSum[pOff + p] *= inv;
    }

    const frames = decodeBeamAndStabilize(fSum, onSum, hasOffset ? offSum : null, pSum, totalFrames, {
      minStableFrames: 6,
    });

    return {
      frames,
      fps: 50,
      durationSec: audioBuffer.duration,
      avgWindowMs: totalMs / starts.length,
      totalMs,
    };
  }
}
