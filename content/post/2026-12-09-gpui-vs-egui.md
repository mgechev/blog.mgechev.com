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

<style>
.gb-wrap{margin:24px 0 28px;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;background:#fff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif;box-sizing:border-box;line-height:1.4}
.gb-wrap *,.gb-wrap *::before,.gb-wrap *::after{box-sizing:border-box}
.gb-hdr{display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:8px 14px;padding-bottom:12px;margin-bottom:14px;border-bottom:1px solid #e2e8f0}
.gb-kicker{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;color:#2563eb;text-transform:uppercase;letter-spacing:.04em}
.gb-title{font-size:16px;font-weight:700;color:#0f172a;margin:2px 0 0;letter-spacing:-.01em}
.gb-meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#64748b;text-align:right}
.gb-panel{border:1px solid #e2e8f0;border-radius:9px;padding:13px 15px;margin-bottom:12px;background:#fcfdff}
.gb-phead{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 10px;padding-bottom:8px;margin-bottom:10px;border-bottom:1px solid #f1f5f9}
.gb-ptitle{font-size:13px;font-weight:700;color:#0f172a}
.gb-psub{font-size:11px;color:#64748b}
.gb-axis-top{display:grid;grid-template-columns:156px 1fr 122px;gap:10px;margin-bottom:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;font-weight:700}
.gb-axis-pos{position:relative;height:16px}
.gb-lbl-120{position:absolute;left:41.65%;transform:translateX(-50%);color:#d97706;white-space:nowrap}
.gb-lbl-60{position:absolute;left:83.35%;transform:translateX(-50%);color:#dc2626;white-space:nowrap}
.gb-row{display:grid;grid-template-columns:156px 1fr 122px;align-items:center;gap:10px;padding:4px 0}
.gb-name{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:#0f172a;min-width:0}
.gb-dot{width:9px;height:9px;border-radius:2px;flex-shrink:0}
.gb-track{position:relative;height:22px;border-radius:4px;background:#f1f5f9;overflow:visible}
.gb-z120{position:absolute;top:0;bottom:0;left:41.65%;width:41.7%;background:rgba(251,191,36,.12);pointer-events:none}
.gb-z60{position:absolute;top:0;bottom:0;left:83.35%;right:0;background:rgba(239,68,68,.12);border-radius:0 4px 4px 0;pointer-events:none}
.gb-l120{position:absolute;top:-3px;bottom:-3px;left:41.65%;border-left:1.5px dashed #d97706;pointer-events:none}
.gb-l60{position:absolute;top:-3px;bottom:-3px;left:83.35%;border-left:1.5px dashed #dc2626;pointer-events:none}
.gb-bar{position:absolute;top:3px;bottom:3px;left:0;border-radius:3px}
.gb-whisker{position:absolute;top:50%;height:2px;transform:translateY(-50%);background:#0f172a;pointer-events:none}
.gb-cap{position:absolute;top:4px;bottom:4px;width:2.5px;border-radius:1px;transform:translateX(-50%);pointer-events:none}
.gb-p50{position:absolute;top:50%;width:7px;height:7px;background:#0f172a;border:1.2px solid #fff;transform:translate(-50%,-50%) rotate(45deg);pointer-events:none}
.gb-vals{text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.25;white-space:nowrap}
.gb-vmain{display:block;font-weight:700;color:#0f172a}
.gb-vp99{display:block;font-size:10.5px;font-weight:600}
.gb-ticks{display:grid;grid-template-columns:156px 1fr 122px;gap:10px;margin-top:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:#64748b}
.gb-tick-row{display:flex;justify-content:space-between}
.gb-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.gb-two .gb-panel{margin-bottom:0}
.gb-mlist{display:flex;flex-direction:column;gap:9px}
.gb-mtop{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;margin-bottom:3px}
.gb-mval{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;font-size:11px;color:#0f172a;white-space:nowrap}
.gb-mtrack{position:relative;height:10px;border-radius:4px;background:#f1f5f9}
.gb-mfill{height:100%;border-radius:4px}
.gb-merr{position:absolute;top:50%;height:2px;transform:translateY(-50%);background:#0f172a}
.gb-foot{margin-top:9px;padding-top:7px;border-top:1px solid #f1f5f9;font-size:10.5px;color:#475569;line-height:1.4}
@media (max-width:640px){
  .gb-wrap{padding:14px 12px}
  .gb-meta{text-align:left}
  .gb-axis-top,.gb-ticks{display:none}
  .gb-row{grid-template-columns:1fr auto;gap:4px 8px;padding:6px 0}
  .gb-track{grid-column:1 / -1}
  .gb-vals{display:flex;gap:8px;align-items:baseline}
  .gb-two{grid-template-columns:1fr}
}
</style>
<div class="gb-wrap" role="region" aria-label="10-trial Song Studio benchmark charts">
  <div class="gb-hdr">
    <div>
      <div class="gb-kicker">10-Trial Round-Robin Benchmark</div>
      <div class="gb-title">GPUI vs. egui vs. Tauri — Song Studio &amp; 64-Bar Tab Editor</div>
    </div>
    <div class="gb-meta">Apple M1 Pro · 1440×900 @ 2× · --release</div>
  </div>
  <div class="gb-panel">
    <div class="gb-phead">
      <span class="gb-ptitle">Rapid Tab Authoring (64-Bar 16th-Note Edits)</span>
      <span class="gb-psub">Lower is better · Bar = Mean · ◆ = p50 · Cap = p99</span>
    </div>
    <div class="gb-axis-top"><span></span><div class="gb-axis-pos"><span class="gb-lbl-120">120Hz (8.33ms)</span><span class="gb-lbl-60">60Hz (16.67ms)</span></div><span></span></div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#059669"></span>egui 0.31 (OpenGL)</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:3.90%;background:#059669"></div><div class="gb-whisker" style="left:3.70%;width:1.80%"></div><div class="gb-cap" style="left:5.50%;background:#059669"></div><div class="gb-p50" style="left:3.70%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">0.78 ±0.02 ms</span><span class="gb-vp99" style="color:#059669">p99 1.10 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#2563eb"></span>GPUI 0.3 (Metal)</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:4.35%;background:#2563eb"></div><div class="gb-whisker" style="left:4.25%;width:2.25%"></div><div class="gb-cap" style="left:6.50%;background:#059669"></div><div class="gb-p50" style="left:4.25%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">0.87 ±0.03 ms</span><span class="gb-vp99" style="color:#059669">p99 1.30 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#d97706"></span>WebView &lt;canvas&gt;</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:13.05%;background:#d97706"></div><div class="gb-whisker" style="left:2.00%;width:81.00%"></div><div class="gb-cap" style="left:83.00%;background:#d97706"></div><div class="gb-p50" style="left:2.00%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">2.61 ±0.03 ms</span><span class="gb-vp99" style="color:#d97706">p99 16.60 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#f43f5e;opacity:.65"></span>React Commit+Layout</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:17.35%;background:#f43f5e;opacity:.6"></div><div class="gb-whisker" style="left:12.90%;width:40.75%"></div><div class="gb-cap" style="left:53.65%;background:#d97706"></div><div class="gb-p50" style="left:12.90%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">3.47 ±0.13 ms</span><span class="gb-vp99" style="color:#d97706">p99 10.73 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#dc2626"></span>React Keystroke→Paint</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:69.65%;background:#dc2626"></div><div class="gb-whisker" style="left:73.50%;width:17.45%"></div><div class="gb-cap" style="left:90.95%;background:#dc2626"></div><div class="gb-p50" style="left:73.50%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">13.93 ±0.07 ms</span><span class="gb-vp99" style="color:#dc2626">p99 18.19 ms</span></div>
    </div>
    <div class="gb-ticks"><span></span><div class="gb-tick-row"><span>0ms</span><span>4ms</span><span>8ms</span><span>12ms</span><span>16ms</span><span>20ms</span></div><span></span></div>
  </div>
  <div class="gb-panel">
    <div class="gb-phead">
      <span class="gb-ptitle">Live Song Studio Playback (5 Stems + 64-Bar Tab)</span>
      <span class="gb-psub">Lower is better · 1,200 measured frames/engine</span>
    </div>
    <div class="gb-axis-top"><span></span><div class="gb-axis-pos"><span class="gb-lbl-120">120Hz (8.33ms)</span><span class="gb-lbl-60">60Hz (16.67ms)</span></div><span></span></div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#2563eb"></span>GPUI 0.3 (Metal)</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:3.95%;background:#2563eb"></div><div class="gb-whisker" style="left:3.80%;width:2.10%"></div><div class="gb-cap" style="left:5.90%;background:#059669"></div><div class="gb-p50" style="left:3.80%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">0.79 ±0.03 ms</span><span class="gb-vp99" style="color:#059669">p99 1.18 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#059669"></span>egui 0.31 (OpenGL)</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:4.50%;background:#059669"></div><div class="gb-whisker" style="left:4.40%;width:4.85%"></div><div class="gb-cap" style="left:9.25%;background:#059669"></div><div class="gb-p50" style="left:4.40%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">0.90 ±0.02 ms</span><span class="gb-vp99" style="color:#059669">p99 1.85 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#d97706"></span>WebView &lt;canvas&gt;</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:12.15%;background:#d97706"></div><div class="gb-whisker" style="left:2.00%;width:78.75%"></div><div class="gb-cap" style="left:80.75%;background:#d97706"></div><div class="gb-p50" style="left:2.00%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">2.43 ±0.05 ms</span><span class="gb-vp99" style="color:#d97706">p99 16.15 ms</span></div>
    </div>
    <div class="gb-row">
      <span class="gb-name"><span class="gb-dot" style="background:#dc2626"></span>Tauri / React DOM</span>
      <div class="gb-track"><div class="gb-z120"></div><div class="gb-z60"></div><div class="gb-l120"></div><div class="gb-l60"></div><div class="gb-bar" style="width:82.95%;background:#dc2626"></div><div class="gb-whisker" style="left:83.10%;width:8.15%"></div><div class="gb-cap" style="left:91.25%;background:#dc2626"></div><div class="gb-p50" style="left:83.10%"></div></div>
      <div class="gb-vals"><span class="gb-vmain">16.59 ±0.01 ms</span><span class="gb-vp99" style="color:#dc2626">p99 18.25 ms</span></div>
    </div>
    <div class="gb-ticks"><span></span><div class="gb-tick-row"><span>0ms</span><span>4ms</span><span>8ms</span><span>12ms</span><span>16ms</span><span>20ms</span></div><span></span></div>
  </div>
  <div class="gb-two">
    <div class="gb-panel">
      <div class="gb-phead"><span class="gb-ptitle">Memory Footprint (RSS)</span><span class="gb-psub">Lower is better · ±1 SD</span></div>
      <div class="gb-mlist">
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#2563eb"></span>GPUI 0.3</span><span class="gb-mval">57.4 ±0.4 MB</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:6.1%;background:#2563eb"></div></div></div>
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#059669"></span>egui 0.31</span><span class="gb-mval">131.3 ±0.5 MB</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:14.0%;background:#059669"></div></div></div>
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#d97706"></span>WebView &lt;canvas&gt;</span><span class="gb-mval">325.3 ±57.0 MB</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:34.6%;background:#d97706"></div><div class="gb-merr" style="left:28.5%;width:12.1%"></div></div></div>
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#dc2626"></span>Tauri / React DOM</span><span class="gb-mval">870.7 ±48.3 MB</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:92.6%;background:#dc2626"></div><div class="gb-merr" style="left:87.5%;width:10.3%"></div></div></div>
      </div>
      <div class="gb-foot">15.2× less RAM on GPUI vs React DOM (16,520 DOM nodes, peaked at 1,008 MB).</div>
    </div>
    <div class="gb-panel">
      <div class="gb-phead"><span class="gb-ptitle">Cold Start → First Paint</span><span class="gb-psub">Lower is better · ±1 SD</span></div>
      <div class="gb-mlist">
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#2563eb"></span>GPUI 0.3 (warm)*</span><span class="gb-mval">96 ±6 ms</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:9.7%;background:#2563eb"></div><div class="gb-merr" style="left:9.2%;width:1.2%"></div></div></div>
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#d97706;opacity:.6"></span>WebView &lt;canvas&gt;†</span><span class="gb-mval">144 ±10 ms</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:14.7%;background:#d97706;opacity:.6"></div><div class="gb-merr" style="left:13.7%;width:2.1%"></div></div></div>
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#059669"></span>egui 0.31</span><span class="gb-mval">198 ±5 ms</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:20.2%;background:#059669"></div><div class="gb-merr" style="left:19.7%;width:1.1%"></div></div></div>
        <div><div class="gb-mtop"><span class="gb-name"><span class="gb-dot" style="background:#dc2626"></span>Tauri / React (64-bar)</span><span class="gb-mval">865 ±99 ms</span></div><div class="gb-mtrack"><div class="gb-mfill" style="width:88.2%;background:#dc2626"></div><div class="gb-merr" style="left:78.1%;width:20.2%"></div></div></div>
      </div>
      <div class="gb-foot">*GPUI first uncached Metal shader compile was 307 ms. †Headless Chromium shell only.</div>
    </div>
  </div>
</div>

Both native renderers stay under `1 ms` — well inside an `8.33 ms` 120 Hz budget across all 10 runs. **GPUI** leads playback (`0.79 ms`) and uses **15× less RAM** than React DOM (`57.4 MB` vs `870.7 MB`, which peaked past `1 GB` across `16,520` DOM nodes). **egui** slightly beats GPUI on rapid authoring (`0.78 ms`, `0.11 ms` pure CPU UI pass). Moving just the heavy view to a WebView `<canvas>` drops median draw time to `0.40 ms` and cuts RAM ~2.7×, though `p99` tails still spike around `16 ms`.

## Conclusion

A native renderer is faster and lighter, no question — though it still comes with trade-offs around ecosystem maturity, accessibility, and web parity.

The nice part is that rewrites in the age of AI are relatively cheap. As I wrote in [Generative Development](https://blog.mgechev.com/2025/10/20/generative-development/), you don't have to guess anymore — you can build working prototypes, run the benchmarks, and decide from real data.
