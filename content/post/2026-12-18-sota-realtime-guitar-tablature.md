---
author: minko_gechev
categories:
- Machine Learning
- Audio
- Guitar
date: 2026-12-18T00:00:00Z
draft: false
tags:
- Machine Learning
- PyTorch
- ONNX
- WebAudio
- Guitar
title: "SOTA Real-Time Guitar Tablature with a 2D Harmonic-Axial Conformer"
og_image: /assets/guitar-ml/guitar-ml-poster.png
url: /2026/12/18/sota-realtime-guitar-tablature
---

Right after I published [my first post](https://blog.mgechev.com/2026/12/16/guitar-ml-fretboard/) on mapping live guitar audio to the fretboard, [Stoyan Stefanov](https://x.com/stoyanstefanov/status/2133664271947243720) tried the browser demo on a nylon-string classical guitar through a room mic. It picked up the notes, but kept guessing off-by-one strings - for example, playing an open high `E` and seeing the 5th fret on the `B` string.

That feedback turned into a much deeper series of experiments. Instead of stopping at a small model tuned mostly for clean electric DI and steel acoustic, I wanted to see if we could push **real-time guitar tablature transcription** to state-of-the-art accuracy across every guitar variation - steel acoustic, mic'd classical nylon, clean electric DI, and unseen electric amps.

## Diagnosing what actually broke

Before designing a new architecture, I ran an error breakdown on the original `2D ResNet + 4-layer Conformer` model across four held-out domains (GuitarSet steel, EGDB clean DI, blind EGSet12 electric, and GAPS classical nylon). Two failure modes stood out immediately:

1. **82.6% of missed notes on nylon were decaying sustain tails** (`> 300 ms` after the pluck). On classical guitar, a bass note often rings quietly into room reverb for 1.5 seconds while newer treble notes are plucked on top. The old model lost track of those ringing tails.
2. **31% to 43% of all false positives were octave (`+12`) and 5th/harmonic (`+7`, `+19`) overtones.** Warm nylon strings have a strong fundamental and soft upper harmonics, making sympathetic resonance easy to confuse with real polyphonic voices.

The root cause was structural: three max-pooling layers inside the old 2D ResNet crushed 144 CQT frequency bins down to 18 coarse bins before the Conformer ever saw them. Once adjacent semitones were collapsed into a single vector, the temporal backbone couldn't compare a pitch cleanly against its harmonics or track one quiet ringing string independently of faster melody notes.

## How the evolved architecture works

To fix both bottlenecks without giving up real-time speed, I replaced the plain 2D ResNet pipeline with a **2D Harmonic-Axial + RoPE Conformer** and trained it across a much broader mix of real guitar recordings - **GuitarSet** (steel acoustic), **EGDB** (clean DI and amps), **IDMT-SMT-Guitar**, **GAPS** (209 mic'd classical nylon tracks, including string-masked Drop-D recordings where strings 1 to 5 are still Standard-E), **Guitar-TECHS** (multi-mic electric DI, amp, and room captures), physical cabinet/room impulse responses, and **SynthTab**.

<style>
.gml-wrap{margin:24px 0 28px;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;background:#fff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif;box-sizing:border-box;line-height:1.45}
.gml-wrap *,.gml-wrap *::before,.gml-wrap *::after{box-sizing:border-box}
.gml-hdr{display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:10px;padding-bottom:12px;margin-bottom:14px;border-bottom:1px solid #e2e8f0}
.gml-kicker{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;color:#0d9488;text-transform:uppercase;letter-spacing:.04em}
.gml-actions,.gml-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.gml-controls{margin-bottom:14px}
.gml-btn,.gml-link-btn{appearance:none;border:1px solid #cbd5e1;border-radius:7px;background:#f8fafc;color:#0f172a;font:600 12.5px/1 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;padding:8px 12px;cursor:pointer;text-decoration:none;transition:background .14s ease,border-color .14s ease}
.gml-btn:hover,.gml-link-btn:hover{background:#f1f5f9;border-color:#94a3b8}
.gml-btn:disabled{opacity:.45;cursor:not-allowed}
.gml-btn-primary{background:#0d9488;border-color:#0d9488;color:#fff}
.gml-btn-primary:hover{background:#0f766e;border-color:#0f766e}
.gml-pill{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:600;padding:4px 9px;border-radius:999px;background:#f0fdfa;border:1px solid #99f6e4;color:#0f766e}
.gml-flow-svg,.gml-fret-svg{display:block;width:100%;height:auto;border:1px solid #f1f5f9;border-radius:8px;background:#fcfdff}
.gml-caption{margin-top:10px;padding:9px 12px;min-height:72px;border-radius:7px;background:#f8fafc;border:1px solid #e2e8f0;font-size:12.5px;color:#334155}
.gml-hero{display:flex;align-items:center;gap:16px;padding:12px 14px;margin-bottom:12px;border-radius:9px;background:#f8fafc;border:1px solid #e2e8f0}
.gml-chord{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:800;min-width:86px;text-align:center;color:#0d9488;line-height:1}
.gml-meta-col{min-width:0;flex:1}
.gml-notes{font-size:13.5px;font-weight:600;color:#0f172a}
.gml-stats{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#64748b;margin-top:3px}
.gml-tab{margin:12px 0 8px;padding:10px 12px;border-radius:8px;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.45;overflow-x:auto}
.gml-legend{font-size:11.5px;color:#64748b}
.gml-table-wrap{overflow-x:auto;margin:16px 0}
.gml-table-wrap table{width:100%;border-collapse:collapse;font-size:13.5px}
.gml-table-wrap th,.gml-table-wrap td{padding:7px 9px;white-space:nowrap}
@media (max-width:640px){
  .gml-wrap{padding:14px 12px}
  .gml-caption{min-height:108px}
  .gml-hero{flex-direction:column;align-items:flex-start;gap:6px}
  .gml-chord{text-align:left;min-width:0}
}
</style>

<div id="gml-pipeline-chart-axial" class="gml-wrap" role="region" aria-label="Interactive 2D Harmonic-Axial guitar-ml pipeline diagram"></div>

Four architectural upgrades drove almost all of the gain:

1. **Three acoustic streams instead of two.** Alongside `6-Harmonic CQT` and `Basic Pitch`, the model now computes causal **delta-HCQT** (`hcqt[t] - hcqt[t-1]`, separating crisp pluck attacks from smooth sustain decay) plus a parallel **`20 ms` Log-Mel** stream to capture fast pick and finger transients that wide CQT wavelets blur.
2. **A 2D Harmonic-Axial front-end replacing the plain 2D ResNet.** Instead of pooling frequency away, a strided convolution maps the 144 CQT bins to **48 exact guitar semitones** and keeps all 48 pitches alive through four Harmonic-Axial blocks:
   - a **Harmonic-Shift Mixer** that gathers `-12, -7, 0, +7, +12, +19, +24` semitones at every frame so each pitch directly checks whether it's a real note or a lower string's overtone,
   - **Frequency Self-Attention** across all 48 semitones for dense polyphonic chords, and
   - **Per-semitone dilated temporal convolutions** (`dilations 1, 3, 9, 27` -> `4.8 s` memory) so every single pitch tracks its own decaying sustain tail independently of newer notes on other strings.
3. **6-layer RoPE Conformer + causal ToneFiLM.** Replacing fixed sinusoidal positions with rotary embeddings (`RoPE`), training in dual mode (`200 ms` causal lookahead and full context) over 5-second windows, and conditioning the encoder with a causal FiLM layer lets the model adapt on the fly to nylon, steel, clean DI, or mic'd amp tone.
4. **Stateful Beam Fretboard Tracker.** Replaces greedy per-frame decoding with a fixed-lag beam search that fuses the model's 49-pitch log-odds directly with fret scores, enforcing ergonomic chord span and same-fret hold hysteresis so notes stop jumping between equivalent strings mid-sustain.

## Benchmark results: SOTA for real-time tablature

Evaluated on the same four held-out test splits - **GuitarSet** (unseen player `p05`, steel acoustic), **EGSet12** (12 completely unseen electric tracks), **EGDB** (40 clean electric DI tracks), and **GAPS** (held-out mic'd classical nylon):

<div class="gml-table-wrap">

| Model (Frame Tab / MP) | GuitarSet | EGSet12 | EGDB DI | GAPS Nylon |
| :--- | :---: | :---: | :---: | :---: |
| Published Tab SOTA (`TabCNN+` / `FX`) | `0.80 / 0.85` | `0.59 / 0.67` | `0.72 / 0.74` | - |
| `YourMT3+` (`46M`, offline pitch) | - | `- / 0.61` | - | `- / 0.58` |
| Original blog model | `0.86 / 0.88` | `0.69 / 0.81` | `0.76 / 0.79` | - |
| **Harmonic-Axial (`15 ms` MPS / browser)** | **`0.88 / 0.89`** | **`0.80 / 0.87`** | **`0.76 / 0.80`** | **`0.65 / 0.75`** |
| **3-Model Ensemble + Beam (`45 ms` MPS)** | **`0.89 / 0.90`** | **`0.81 / 0.88`** | **`0.77 / 0.81`** | **`0.66 / 0.75`** |

</div>

Averaged across all four domains, the 3-model ensemble reaches **`0.806` Note-Event Tab F1 / `0.869` Pitch F1** (`0.726 / 0.818` on GAPS Nylon vs. `0.698` Pitch for `YourMT3+`) and `0.783 / 0.833` frame-level in `45 ms` on Apple Silicon MPS. Even solo, the Harmonic-Axial model runs in **`14.7 ms`** on MPS (`45 ms` on CPU in the browser) and hits `0.828` MP in strict `200 ms` causal mode, matching bidirectional accuracy.

To close the single-player `p05` caveat, I also ran full **6-fold leave-one-player-out cross-validation on GuitarSet** (pretraining strictly on non-GuitarSet data with zero GuitarSet tracks, then fine-tuning 6 independent folds across players `p00` to `p05`): the solo Harmonic-Axial model reaches **`0.856 +/- 0.015` Frame Tab F1 / `0.894 +/- 0.006` MP / `95.8%` TDR** (`0.852 +/- 0.014` in strict `200 ms` causal mode), beating offline `FretNet` (`0.816`) on all 6 players. In a strict rolling `2.0 s` causal ring-buffer replay (zero future audio, zero track-level normalization), it holds **`0.873` official `mir_eval` MP** (zero drop vs. offline) at **`143 ms`** end-to-end latency and `0.01` string flips per second. Dedicated offline *pitch-only* models that don't predict strings or frets still edge us out by a few points on classical nylon pitch alone, and heavily distorted rock/metal stems remain harder than clean guitar, but for **real-time, multi-guitar tablature transcription**, this sets a new bar across steel, clean DI, and zero-shot electric while running live.

## Try the new model in your browser

Because the Harmonic-Axial front-end uses parallel dilated convolutions with zero RNN layers, it exports cleanly to a single self-contained `23.8 MB` INT8 ONNX model (`0.9999` logit correlation against PyTorch FP32, `45 ms` CPU). Try the electric clips, the mic'd classical nylon clip, or plug in your own guitar below:

<div id="gml-live-demo" class="gml-wrap" role="region" aria-label="Live in-browser guitar-ml Harmonic-Axial fretboard demo"></div>

<script type="module">
import { mountAxialPipelineChart } from '/assets/guitar-ml/pipeline_chart_axial.js';
import { mountLiveDemo } from '/assets/guitar-ml/live_demo.js?rev=5';

const chartEl = document.getElementById('gml-pipeline-chart-axial');
if (chartEl) mountAxialPipelineChart(chartEl);
const demoEl = document.getElementById('gml-live-demo');
if (demoEl) mountLiveDemo(demoEl, '/assets/guitar-ml');
</script>

All training scripts, architecture code, and the live desktop server are open source at [mgechev/guitar-ml](https://github.com/mgechev/guitar-ml).
