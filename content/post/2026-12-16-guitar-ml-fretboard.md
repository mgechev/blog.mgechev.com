---
author: minko_gechev
categories:
- Machine Learning
- Audio
- Guitar
date: 2026-12-16T00:00:00Z
draft: false
tags:
- Machine Learning
- PyTorch
- ONNX
- WebAudio
- Guitar
title: "Mapping Live Guitar Playing to the Fretboard with Machine Learning"
og_image: /assets/guitar-ml/guitar-ml-poster.png
url: /2026/12/16/guitar-ml-fretboard
---

While building [Guitarist Tools](https://guitarist.tools), I wanted to add a live fretboard view that shows what I'm playing in real time.

Turns out, this isn't as simple as running a pitch detector. On a guitar, you can play the exact same note in the exact same octave in multiple places on the neck - open high `e` and the 5th fret on the `B` string are the same pitch, so frequency alone won't tell you where your hand is. On top of that, I wanted this to work with chords, which the mathematical pitch detector I already built doesn't handle well.

My intuition was that fretboard position is mostly a context problem. The model is tracking what I've been playing for the last couple of seconds and it knows that if I just played something, I'm going to likely play a note in the same neighborhood on the fretboard. Combining that context with harmonic clues from each string and a better polyphonic pitch detector gave me a nice excuse to experiment with a small ML pipeline.

## How it works

I plug my guitar into a small portable audio interface (an iRig USB) so I can practice anywhere with a clean DI signal. What comes out of the interface isn't notes or frequencies - it's just pickup voltage samples over time.

From there, the audio goes into two parallel paths. The first is a 6-Harmonic CQT (Constant-Q Transform, which converts raw audio into a time-by-frequency grid spaced by guitar frets rather than linear Hz). Stacking 6 harmonics (`0.5x` through `5x`) lets the model see both the fundamental frequencies and subtle overtone shifts caused by string thickness and fret position.

The catch is that plucking a single string excites many harmonics at once. An open low `E` naturally rings with `E`, `B`, and `G#` overtones, so just looking at frequency peaks makes it hard to tell what's actually being played in a chord. To separate real notes from overtones, the second path runs [Basic Pitch](https://github.com/spotify/basic-pitch) by Spotify, a small pre-trained neural network that handles polyphonic chords well even on guitars my model has never heard before.

<style>
.gml-wrap{margin:24px 0 28px;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;background:#fff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif;box-sizing:border-box;line-height:1.45}
.gml-wrap *,.gml-wrap *::before,.gml-wrap *::after{box-sizing:border-box}
.gml-hdr{display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:10px;padding-bottom:12px;margin-bottom:14px;border-bottom:1px solid #e2e8f0}
.gml-kicker{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;color:#0d9488;text-transform:uppercase;letter-spacing:.04em}
.gml-title{font-size:16px;font-weight:700;color:#0f172a;margin-top:2px;letter-spacing:-.01em}
.gml-actions,.gml-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.gml-controls{margin-bottom:14px}
.gml-btn,.gml-link-btn{appearance:none;border:1px solid #cbd5e1;border-radius:7px;background:#f8fafc;color:#0f172a;font:600 12.5px/1 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;padding:8px 12px;cursor:pointer;text-decoration:none;transition:background .14s ease,border-color .14s ease}
.gml-btn:hover,.gml-link-btn:hover{background:#f1f5f9;border-color:#94a3b8}
.gml-btn:disabled{opacity:.45;cursor:not-allowed}
.gml-btn-primary{background:#0d9488;border-color:#0d9488;color:#fff}
.gml-btn-primary:hover{background:#0f766e;border-color:#0f766e}
.gml-pill{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:600;padding:4px 9px;border-radius:999px;background:#f0fdfa;border:1px solid #99f6e4;color:#0f766e}
.gml-flow-svg,.gml-fret-svg{display:block;width:100%;height:auto;border:1px solid #f1f5f9;border-radius:8px;background:#fcfdff}
.gml-caption{margin-top:10px;padding:9px 12px;min-height:60px;border-radius:7px;background:#f8fafc;border:1px solid #e2e8f0;font-size:12.5px;color:#334155}
.gml-hero{display:flex;align-items:center;gap:16px;padding:12px 14px;margin-bottom:12px;border-radius:9px;background:#f8fafc;border:1px solid #e2e8f0}
.gml-chord{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:800;min-width:86px;text-align:center;color:#0d9488;line-height:1}
.gml-meta-col{min-width:0;flex:1}
.gml-notes{font-size:13.5px;font-weight:600;color:#0f172a}
.gml-stats{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#64748b;margin-top:3px}
.gml-tab{margin:12px 0 8px;padding:10px 12px;border-radius:8px;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.45;overflow-x:auto}
.gml-legend{font-size:11.5px;color:#64748b}
@media (max-width:640px){
  .gml-wrap{padding:14px 12px}
  .gml-caption{min-height:94px}
  .gml-hero{flex-direction:column;align-items:flex-start;gap:6px}
  .gml-chord{text-align:left;min-width:0}
}
</style>

<div id="gml-pipeline-chart" class="gml-wrap" role="region" aria-label="Interactive guitar-ml pipeline diagram"></div>

Next, the 6-Harmonic CQT goes through a 2D ResNet (a convolutional neural network with residual connections) to pick up local pitch and string-timbre clues from the harmonics, while a small linear adapter projects Basic Pitch's predictions into the same feature space so the two streams can be fused.

At this stage, each frame has pitch and timbre clues, though the same note could still belong on different strings. That's where the Conformer comes in - a Transformer encoder with self-attention, feed-forward layers, and short `300 ms` temporal convolutions. It combines ResNet's harmonic timbre clues with what I've played over the past couple of seconds (self-attention) plus pick attacks and mutes (temporal convolutions) to decide which string and fret each note belongs on.

I trained the models on open guitar datasets - **EGDB** (clean electric DI and amp), **GuitarSet** (steel-string acoustic), **IDMT-SMT-Guitar**, **GAPS** (mic'd nylon-string classical guitar, including Standard-E and Drop-D recordings), **Guitar-TECHS** (multi-mic electric DI, amp, and room captures), and **SynthTab** - and validated blind on **EGSet12** (an unseen electric guitar) and held-out GAPS nylon performances to make sure it generalizes across pickups, microphones, and string types.

Once the sequence leaves the Conformer, lightweight output heads translate the internal representation into pitch probabilities, string onsets/offsets, and per-string fret scores. From there, a small Viterbi tracker blends `60%` Basic Pitch with `40%` of the model's pitch head, scores physically playable fingerings, and locks the displayed position so notes don't jump around on screen.

## Try it in your browser

The live widget below runs my best single checkpoint (**2D Harmonic-Axial + 6-layer RoPE Conformer**, `23.8 MB` quantized to INT8 with `0.9999` logit correlation against PyTorch FP32, plus `225 KB` for Basic Pitch) completely locally in your browser via ONNX Runtime Web with no backend.

You can try one of the electric or nylon classical demo clips below, or plug in a microphone / audio interface like an iRig:

<div id="gml-live-demo" class="gml-wrap" role="region" aria-label="Live in-browser guitar-ml fretboard demo"></div>

<script type="module">
import { initBlogGuitarMlWidgets } from '/assets/guitar-ml/live_demo.js?rev=5';
initBlogGuitarMlWidgets('/assets/guitar-ml');
</script>

## Pushing accuracy further

To handle warm mic'd nylon strings (where quiet sustain tails fade into room reverb and harmonic overtones trigger false positives), I replaced the plain 2D ResNet with a **2D Harmonic-Axial front-end** (causal delta-HCQT, a parallel `20 ms` Log-Mel attack stream, an explicit harmonic-shift mixer across `-12, -7, 0, +7, +12, +19, +24` semitones, frequency self-attention over all 48 frets, and dilated per-semitone temporal convolutions with `4.8 s` sustain memory) paired with a 6-layer RoPE Conformer and a stateful beam fretboard tracker. Solo, this checkpoint reaches `0.772` Frame Tab F1 / `0.829` Frame MP F1 (`0.800 / 0.873` on blind EGSet12 electric, `0.658 / 0.752` on GAPS nylon, `0.882 / 0.892` on GuitarSet steel). On a desktop GPU, ensembling three complementary architectures runs in **`45 ms`** per 2-second window on Apple Silicon MPS and pushes overall accuracy to **`0.806` Note-Event Tab F1 / `0.869` Pitch F1** averaged across all four domains (`0.891 / 0.899` Frame Tab/MP on GuitarSet steel, `0.806 / 0.878` on blind EGSet12 electric, `0.833 / 0.869` Note F1 on EGDB DI, and `0.726 / 0.818` Note F1 on mic'd GAPS nylon).

If you're curious about the internals - tensor shapes, attention maps, and how the Viterbi scoring behaves - you can explore the [full interactive pipeline visualization](https://mgechev.github.io/visualizations/guitar_ml/) or check out the code in [mgechev/guitar-ml](https://github.com/mgechev/guitar-ml).
