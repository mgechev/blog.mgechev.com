/** In-browser ONNX Runtime Web engine running Basic Pitch (225 KB) + guitar-ml 2D Harmonic-Axial INT8 (23.8 MB). */

import { decodeV4Window } from './v4_decoder.js?v=3';

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.min.js';
const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
const BP_SR = 22050;
const BP_WIN = 43844;
const HCQT_SR = 25600;
const HCQT_WIN = 51200;
const NUM_FRAMES = 100;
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

/** Fast linear resampler (sufficient for 22.05/25.6 kHz guitar DI in browser). */
export function resampleLinear(input, srcRate, dstRate, targetLen = null) {
  const ratio = srcRate / dstRate;
  const outLen = targetLen ?? Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  const last = input.length - 1;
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
    for (let p = 0; p < 49; p++) {
      out[dstBase + p] = notesData[s0 + p] * (1 - f) + notesData[s1 + p] * f;
      out[dstBase + 49 + p] = onsetsData[s0 + p] * (1 - f) + onsetsData[s1 + p] * f;
    }
  }
  return out;
}

export class BrowserGuitarV4Engine {
  constructor(assetBase) {
    this.assetBase = assetBase.replace(/\/$/, '');
    this.bpSess = null;
    this.v4Sess = null;
    this.ort = null;
  }

  async ensureLoaded(onProgress) {
    if (this.bpSess && this.v4Sess) return;
    onProgress?.('Loading ONNX Runtime Web (WASM)...');
    this.ort = await loadOrtRuntime();

    onProgress?.('Downloading Basic Pitch (225 KB) + guitar-ml INT8 (23.8 MB)...');
    const [bpBuf, v4Buf] = await Promise.all([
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
    [this.bpSess, this.v4Sess] = await Promise.all([
      this.ort.InferenceSession.create(new Uint8Array(bpBuf), opts),
      this.ort.InferenceSession.create(new Uint8Array(v4Buf), opts),
    ]);
  }

  /** Run real Basic Pitch + guitar-ml v4 ONNX inference on one 2.0 s audio window. */
  async inferWindow(monoAudio, sampleRate, prevState = null) {
    const t0 = performance.now();
    const wav22k = resampleLinear(monoAudio, sampleRate, BP_SR, BP_WIN);
    const wav25k6 = resampleLinear(monoAudio, sampleRate, HCQT_SR, HCQT_WIN);

    const bpInput = new this.ort.Tensor('float32', wav22k, [1, BP_WIN, 1]);
    const bpOut = await this.bpSess.run({ 'serving_default_input_2:0': bpInput });
    const notesTensor = bpOut['StatefulPartitionedCall:1'];
    const onsetsTensor = bpOut['StatefulPartitionedCall:2'];
    const bpFeatures = alignBasicPitch(notesTensor.data, onsetsTensor.data, notesTensor.dims[1]);

    const v4Out = await this.v4Sess.run({
      wav_25k6: new this.ort.Tensor('float32', wav25k6, [1, HCQT_WIN]),
      bp_features: new this.ort.Tensor('float32', bpFeatures, [1, NUM_FRAMES, 98]),
    });

    const frames = decodeV4Window(
      bpFeatures,
      v4Out.frame_logits.data,
      v4Out.pitch_logits.data,
      v4Out.onset_logits.data,
      NUM_FRAMES,
      prevState,
      v4Out.offset_logits?.data ?? null,
    );
    return { frames, ms: performance.now() - t0 };
  }

  /** Analyze an entire short demo clip (e.g. 8 s) in 2.0 s windows using real browser ONNX. */
  async analyzeClip(audioBuffer, onProgress) {
    const mono = audioBuffer.getChannelData(0);
    const sr = audioBuffer.sampleRate;
    const winSamples = Math.round(sr * 2.0);
    const numWindows = Math.max(1, Math.ceil(mono.length / winSamples));
    const allFrames = [];
    let totalMs = 0;
    let prevState = null;

    for (let w = 0; w < numWindows; w++) {
      onProgress?.(`Running browser ONNX inference (${w + 1}/${numWindows})...`);
      const slice = new Float32Array(winSamples);
      const start = w * winSamples;
      const end = Math.min(mono.length, start + winSamples);
      slice.set(mono.subarray(start, end));

      const { frames, ms } = await this.inferWindow(slice, sr, prevState);
      totalMs += ms;
      for (const fr of frames) allFrames.push(fr);
      const last = frames[frames.length - 1];
      prevState = last ? { frets: last.frets, handCenter: last.handCenter } : prevState;
    }

    return {
      frames: allFrames,
      fps: 50,
      durationSec: audioBuffer.duration,
      avgWindowMs: totalMs / numWindows,
      totalMs,
    };
  }
}
