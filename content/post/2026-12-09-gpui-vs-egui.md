---
author: minko_gechev
categories:
- Rust
- Performance
- UI
date: 2026-12-09T00:00:00Z
draft: false
tags:
- Rust
- GPUI
- egui
- Tauri
- Performance
title: "Comparing egui and GPUI for a Desktop Music App"
og_image: /images/gpui-vs-egui/benchmark-chart.png
url: /2026/12/09/gpui-vs-egui
---

Over the past week I've been building [Guitarist Tools](https://guitarist.tools) to improve my guitar practice routine — exercises, a 64-bar tab editor, stem playback, and Neural Amp Modeler (NAM) processing.

I started with Tauri and React so I could ship across desktop and the web from one codebase while keeping the audio DSP in Rust. After a while, though, I noticed dropped frames and inconsistent UI latency on dense screens. To see what a native Rust renderer would buy me, I prototyped the same heavy screen in **egui** and **GPUI** and benchmarked them against Tauri.

## The Benchmark

I rendered a Song Studio with a master waveform, 5 stereo stem lanes (`1,440` waveform bars, live meters, moving playhead), and a 64-bar 16th-note tab editor (`1,024` columns, `1,536+` notes with bends, slurs, vibrato, and double beams).

![Song Studio and 64-bar tab editor benchmark scene](/images/gpui-vs-egui/studio-benchmark.png)

I ran **10 round-robin trials** (`120` frames per scenario, `1,200` measured frames per engine) in `--release` mode at `1440×900 @ 2×` on an Apple M1 Pro:

![GPUI vs egui vs Tauri 10-trial benchmark chart](/images/gpui-vs-egui/benchmark-chart.png)

Both native renderers stay under `1 ms` — well inside an `8.33 ms` 120 Hz budget across all 10 runs. **GPUI** leads playback (`0.79 ms`) and uses **15× less RAM** than React DOM (`57.4 MB` vs `870.7 MB`, which peaked past `1 GB` across `16,520` DOM nodes). **egui** slightly beats GPUI on rapid authoring (`0.78 ms`, `0.11 ms` pure CPU UI pass). Moving just the heavy view to a WebView `<canvas>` drops median draw time to `0.40 ms` and cuts RAM ~2.7×, though `p99` tails still spike around `16 ms`.

## Conclusion

A native renderer is faster and lighter, no question — though it still comes with trade-offs around ecosystem maturity, accessibility, and web parity.

The nice part is that rewrites in the age of AI are relatively cheap. As I wrote in [Generative Development](https://blog.mgechev.com/2025/10/20/generative-development/), you don't have to guess anymore — you can build working prototypes, run the benchmarks, and decide from real data.
