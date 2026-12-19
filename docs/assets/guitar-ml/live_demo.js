/** Interactive in-browser guitar-ml live fretboard demo (demo WAV clips + live Mic/iRig). */

import { BrowserGuitarV4Engine } from './onnx_engine.js?v=4';
import { mountCompactPipelineChart } from './pipeline_chart.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STRING_LABELS = ['E', 'A', 'D', 'G', 'B', 'e'];
const IV_COLORS = { R: '#0d9488', '3': '#2563eb', b3: '#2563eb', '5': '#7c3aed', '7': '#d97706', b7: '#d97706' };

function el(tag, cls, text = null) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function sEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
}

function renderFretboardSvg(svg, frame) {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const left = 48, top = 22, fretW = 46, strGap = 22;
  const frets = frame?.frets ?? [-1, -1, -1, -1, -1, -1];
  const intervals = frame?.intervals ?? [];
  const fretted = frets.filter((f) => f > 0);

  if (fretted.length) {
    const minF = Math.min(...fretted);
    const maxF = Math.min(15, Math.max(...fretted));
    svg.appendChild(sEl('rect', {
      x: left + (minF - 1) * fretW + 3, y: top - 10,
      width: Math.max(1, maxF - minF + 1) * fretW - 6, height: 5 * strGap + 20, rx: 8,
      fill: 'rgba(13, 148, 136, 0.08)', stroke: '#0d9488', 'stroke-dasharray': '4 3',
    }));
  }

  for (let f = 0; f <= 15; f++) {
    const x = left + f * fretW;
    svg.appendChild(sEl('line', {
      x1: x, y1: top, x2: x, y2: top + 5 * strGap,
      stroke: f === 0 ? '#0f172a' : '#cbd5e1', 'stroke-width': f === 0 ? 3.5 : 1.2,
    }));
    if (f > 0) {
      svg.appendChild(sEl('text', {
        x: x - fretW / 2, y: top + 5 * strGap + 20, 'text-anchor': 'middle',
        fill: '#64748b', 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': '10',
      }, String(f)));
    }
    if ([3, 5, 7, 9, 12, 15].includes(f)) {
      svg.appendChild(sEl('circle', { cx: x - fretW / 2, cy: top + 2.5 * strGap, r: 3.5, fill: '#e2e8f0' }));
    }
  }

  for (let s = 0; s < 6; s++) {
    const y = top + (5 - s) * strGap;
    svg.append(
      sEl('line', { x1: left, y1: y, x2: left + 15 * fretW, y2: y, stroke: '#94a3b8', 'stroke-width': (2.1 - s * 0.22).toFixed(2) }),
      sEl('text', { x: 14, y: y + 4, fill: '#334155', 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': '11.5', 'font-weight': '700' }, STRING_LABELS[s]),
    );
    const fret = frets[s];
    if (fret >= 0 && fret <= 15) {
      const cx = fret === 0 ? left - 12 : left + (fret - 0.5) * fretW;
      const iv = intervals[s] || '•';
      const fill = IV_COLORS[iv] || '#0d9488';
      svg.append(
        sEl('circle', { cx, cy: y, r: 9.5, fill, stroke: '#ffffff', 'stroke-width': '1.6' }),
        sEl('text', { x: cx, y: y + 3.5, 'text-anchor': 'middle', fill: '#ffffff', 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': '9', 'font-weight': '700' }, fret === 0 ? '0' : String(fret)),
      );
    }
  }
}

export function mountLiveDemo(root, assetBase) {
  const engine = new BrowserGuitarV4Engine(assetBase);
  const clipCache = new Map();

  let audioCtx = null;
  let activeSource = null;
  let rafId = null;
  let micStream = null;
  let micNode = null;
  let micRunning = false;
  const tabHistory = [];

  const statusPill = el('span', 'gml-pill', 'Ready (loads 24 MB ONNX on click)');

  const btnChords = el('button', 'gml-btn gml-btn-primary', '▶ Play Clean Electric Chords');
  const btnRiff = el('button', 'gml-btn', '▶ Play Electric Riff');
  const btnNylon = el('button', 'gml-btn', '▶ Play Nylon Classical');
  const btnMic = el('button', 'gml-btn', '🎸 Use Mic / Audio Interface');
  const btnStop = el('button', 'gml-btn', '■ Stop');
  btnChords.type = btnRiff.type = btnNylon.type = btnMic.type = btnStop.type = 'button';
  btnStop.disabled = true;

  const controls = el('div', 'gml-controls');
  controls.append(btnChords, btnRiff, btnNylon, btnMic, btnStop, statusPill);

  const hero = el('div', 'gml-hero');
  const chordVal = el('div', 'gml-chord', '-');
  const metaWrap = el('div', 'gml-meta-col');
  const notesLine = el('div', 'gml-notes', 'Click an electric or nylon demo clip, or plug in your guitar interface');
  const statsLine = el('div', 'gml-stats', 'Basic Pitch (225 KB) + HCQT + 20ms Log-Mel + 2D Harmonic-Axial + 6-Layer RoPE Conformer (23.8 MB INT8)');
  metaWrap.append(notesLine, statsLine);
  hero.append(chordVal, metaWrap);

  const svg = sEl('svg', { viewBox: '0 0 755 166', class: 'gml-fret-svg', role: 'img', 'aria-label': 'Live predicted guitar fretboard' });
  const tabPre = el('pre', 'gml-tab', 'e|---\nB|---\nG|---\nD|---\nA|---\nE|---');
  const legend = el('div', 'gml-legend', 'Colors: Teal = Root · Blue = 3rd · Purple = 5th · Amber = 7th · Runs completely locally in your browser.');

  root.replaceChildren(controls, hero, svg, tabPre, legend);
  renderFretboardSvg(svg, null);

  function stopAll() {
    micRunning = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (activeSource) { try { activeSource.stop(); } catch { /* ignore */ } activeSource = null; }
    if (micNode) { try { micNode.disconnect(); } catch { /* ignore */ } micNode = null; }
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    btnStop.disabled = true;
  }

  function pushTabColumn(frets) {
    const key = frets.join(',');
    if (frets.every((f) => f < 0)) return;
    if (tabHistory.length && tabHistory[tabHistory.length - 1].key === key) return;
    tabHistory.push({ key, frets: frets.slice() });
    if (tabHistory.length > 18) tabHistory.shift();
    const lines = [5, 4, 3, 2, 1, 0].map((s) => {
      const cols = tabHistory.map((col) => {
        const f = col.frets[s];
        return f < 0 ? '---' : String(f).padStart(2, '-').padEnd(3, '-');
      });
      return `${STRING_LABELS[s]}|-${cols.join('')}`;
    });
    tabPre.textContent = lines.join('\n');
  }

  function applyFrame(fr, latencyText) {
    chordVal.textContent = fr.chord;
    notesLine.textContent = fr.notes.length
      ? `Notes: ${fr.notes.join(' · ')} (${Math.round(fr.certainty * 100)}% certainty)`
      : 'Listening for guitar notes...';
    if (latencyText) statsLine.textContent = latencyText;
    renderFretboardSvg(svg, fr);
    pushTabColumn(fr.frets);
  }

  async function runDemoClip(filename, label) {
    stopAll();
    tabHistory.length = 0;
    btnStop.disabled = false;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      await engine.ensureLoaded((msg) => { statusPill.textContent = msg; });

      let cached = clipCache.get(filename);
      if (!cached) {
        statusPill.textContent = `Fetching ${label}...`;
        const resp = await fetch(`${assetBase}/${filename}`);
        if (!resp.ok) throw new Error(`Failed to fetch ${filename}`);
        const buf = await audioCtx.decodeAudioData(await resp.arrayBuffer());
        const analysis = await engine.analyzeClip(buf, (msg) => { statusPill.textContent = msg; });
        cached = { buf, analysis };
        clipCache.set(filename, cached);
      }

      const { buf, analysis } = cached;
      statusPill.textContent = `Playing · ${Math.round(analysis.avgWindowMs)} ms / 2s window (WASM)`;
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      const startTime = audioCtx.currentTime;
      src.start(startTime);
      activeSource = src;

      const tick = () => {
        if (!activeSource) return;
        const elapsed = audioCtx.currentTime - startTime;
        if (elapsed >= buf.duration) {
          stopAll();
          statusPill.textContent = `Finished (${Math.round(analysis.avgWindowMs)} ms/window in browser WASM)`;
          return;
        }
        const idx = Math.min(analysis.frames.length - 1, Math.floor(elapsed * analysis.fps));
        applyFrame(
          analysis.frames[idx],
          `Real browser ONNX · ${elapsed.toFixed(1)}s / ${buf.duration.toFixed(1)}s · ${Math.round(analysis.avgWindowMs)} ms per 2s window`,
        );
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch (err) {
      statusPill.textContent = `Error: ${err.message}`;
      stopAll();
    }
  }

  async function startMicLive() {
    stopAll();
    tabHistory.length = 0;
    btnStop.disabled = false;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      await engine.ensureLoaded((msg) => { statusPill.textContent = msg; });

      statusPill.textContent = 'Requesting microphone / guitar interface...';
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const src = audioCtx.createMediaStreamSource(micStream);
      const sr = audioCtx.sampleRate;
      const ring = new Float32Array(sr * 2);
      const proc = audioCtx.createScriptProcessor(2048, 1, 1);
      proc.onaudioprocess = (ev) => {
        const chunk = ev.inputBuffer.getChannelData(0);
        ring.copyWithin(0, chunk.length);
        ring.set(chunk, ring.length - chunk.length);
      };
      const zeroGain = audioCtx.createGain();
      zeroGain.gain.value = 0;
      src.connect(proc);
      proc.connect(zeroGain);
      zeroGain.connect(audioCtx.destination);
      micNode = zeroGain;
      micRunning = true;
      statusPill.textContent = 'Live Mic / Audio Interface active (running ONNX in browser)';

      let prevState = null;
      let quietHops = 0;
      const loop = async () => {
        if (!micRunning) return;
        const snap = ring.slice();
        let rms = 0;
        for (let i = snap.length - 4096; i < snap.length; i++) rms += snap[i] * snap[i];
        rms = Math.sqrt(rms / 4096);
        if (rms > 0.0025) {
          quietHops = 0;
          const { frame, ms } = await engine.inferLiveHop(snap, sr, prevState);
          if (frame) {
            prevState = { frets: frame.frets, handCenter: frame.handCenter };
            applyFrame(frame, `Live ONNX · ${Math.round(ms)} ms/hop · RMS ${(rms * 100).toFixed(1)}%`);
          }
        } else {
          quietHops++;
          if (quietHops >= 3) {
            prevState = null;
            chordVal.textContent = '-';
            notesLine.textContent = 'Pluck a string or strum a chord...';
            renderFretboardSvg(svg, null);
          }
        }
        if (micRunning) setTimeout(loop, 60);
      };
      loop();
    } catch (err) {
      statusPill.textContent = `Audio input unavailable: ${err.message}`;
      stopAll();
    }
  }

  btnChords.addEventListener('click', () => runDemoClip('egdb_chords.wav', 'Clean Electric Chords'));
  btnRiff.addEventListener('click', () => runDemoClip('egdb_riff.wav', 'Electric Riff'));
  btnNylon.addEventListener('click', () => runDemoClip('gaps_nylon.wav', 'Nylon Classical'));
  btnMic.addEventListener('click', startMicLive);
  btnStop.addEventListener('click', () => { stopAll(); statusPill.textContent = 'Stopped'; });
}

export function initBlogGuitarMlWidgets(assetBase) {
  const chartEl = document.getElementById('gml-pipeline-chart');
  if (chartEl) mountCompactPipelineChart(chartEl);
  const demoEl = document.getElementById('gml-live-demo');
  if (demoEl) mountLiveDemo(demoEl, assetBase);
}
