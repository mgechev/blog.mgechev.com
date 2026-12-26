/**
 * Interactive Voice Isolation Landscape Demo for blog.mgechev.com
 * - Pre-recorded Mode (EN / BG): runs the 8.3 MB INT8 ONNX neural network directly
 *   in the user's browser on the noisy room audio to generate both separated speaker
 *   tracks on-device; automatically falls back to pre-generated WAV tracks if the
 *   device does not support ONNX Runtime Web / WebAssembly.
 * - Live Mic Mode: real-time in-browser ONNX separation (requires headphones).
 */

import {
  BrowserHearUsEngine,
  HOP_SAMPLES,
  MODEL_SR,
  WIN_SAMPLES,
  downsampleTo16k,
  isOnnxSupported,
} from './hearus-onnx.js?rev=3';

function el(tag, cls, text = null) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function playIconSvg(playing) {
  return playing
    ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1.5"/><rect x="14" y="4" width="4" height="16" rx="1.5"/></svg>'
    : '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="margin-left:2px"><path d="M8 5.14v14l11-7-11-7z"/></svg>';
}

function checkSvg() {
  return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
}

function makeBars(count, cls, barCls) {
  const wrap = el('div', cls);
  const bars = [];
  for (let i = 0; i < count; i++) {
    const b = el('span', barCls);
    wrap.appendChild(b);
    bars.push(b);
  }
  return { wrap, bars };
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function rmsFromAnalyser(analyser, buf) {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

function float32ToAudioBuffer(ctx, pcm16k) {
  const ab = ctx.createBuffer(1, pcm16k.length, MODEL_SR);
  ab.getChannelData(0).set(pcm16k);
  return ab;
}

export function mountHearUsDemo(root, assetBase) {
  const onnxEngine = new BrowserHearUsEngine(assetBase);

  // State
  let mode = 'en'; // 'en' | 'bg' | 'mic'
  let playing = false;
  let isolate = false;
  let isolationBlend = 1.0; // 0.5..1.0
  let speakerEnabled = [true, true]; // [Speaker 1, Speaker 2]
  let busyStatus = null; // Non-null while loading/running ONNX

  // Web Audio graph for pre-recorded EN / BG clips
  let audioCtx = null;
  // { en?: { mix, s1?, s2?, source: 'onnx'|'fallback'|null, avgMs?: number }, bg?: ... }
  const sampleBuffers = {};
  const stemJobs = {}; // In-flight separation promises per language
  let sampleNodes = null;
  let sampleStartCtxTime = 0;
  let sampleOffsetSec = 0;

  // Live Mic Web Audio + ONNX state
  let micStream = null;
  let micProcessor = null;
  let micRunning = false;
  let micBusy = false;
  let micWinBuf = new Float32Array(WIN_SAMPLES);
  let micAcc = [];
  let micPlayCursor = 0;
  let micLastLatency = 0;
  let micLiveLevel = 0;
  let micStemLevels = [0, 0];

  let rafId = null;
  const analyserBuf = new Float32Array(256);

  // --- Build Landscape Studio Dark UI ---
  root.className = 'hu-shell';

  // Topbar
  const topbar = el('div', 'hu-topbar');
  const brand = el('div', 'hu-brand');
  const icon = document.createElement('img');
  icon.src = `${assetBase}/hearus-icon.png`;
  icon.alt = 'Voice isolation app icon';
  icon.className = 'hu-app-icon';
  const titleWrap = el('div', 'hu-title-wrap');
  titleWrap.append(
    el('span', 'hu-title', 'Voice Isolation'),
    el('span', 'hu-subtitle', '8.3 MB ONNX · On-device'),
  );
  brand.append(icon, titleWrap);

  const segmented = el('div', 'hu-segmented');
  segmented.setAttribute('role', 'group');
  segmented.setAttribute('aria-label', 'Audio source');
  const btnModeEn = el('button', 'hu-seg-btn', 'English');
  const btnModeBg = el('button', 'hu-seg-btn', 'Български');
  const btnModeMic = el('button', 'hu-seg-btn', 'Live Mic');
  btnModeEn.type = btnModeBg.type = btnModeMic.type = 'button';
  btnModeEn.setAttribute('aria-pressed', 'true');
  btnModeBg.setAttribute('aria-pressed', 'false');
  btnModeMic.setAttribute('aria-pressed', 'false');
  segmented.append(btnModeEn, btnModeBg, btnModeMic);

  const statusPill = el('span', 'hu-status-pill', 'Ready · English');
  statusPill.setAttribute('aria-live', 'polite');

  topbar.append(brand, segmented, statusPill);

  // Landscape Grid
  const grid = el('div', 'hu-landscape');
  const leftPane = el('div', 'hu-pane');
  const rightPane = el('div', 'hu-pane');

  // Left: Hero Card
  const heroCard = el('div', 'hu-hero-card');
  const heroTop = el('div', 'hu-hero-top');
  const playBtn = el('button', 'hu-play-btn');
  playBtn.type = 'button';
  playBtn.dataset.playing = 'false';
  playBtn.setAttribute('aria-label', 'Play noisy room audio');
  playBtn.innerHTML = playIconSvg(false);

  const heroCopy = el('div', 'hu-hero-copy');
  const heroState = el('div', 'hu-hero-state');
  const heroStateText = el('span', '', 'Paused');
  const liveDot = el('span', 'hu-live-dot');
  liveDot.dataset.live = 'false';
  heroState.append(heroStateText, liveDot);
  const heroSummary = el('div', 'hu-hero-summary', 'Tap play, then toggle Isolate');
  heroCopy.append(heroState, heroSummary);

  const mainMeter = makeBars(5, 'hu-bars', 'hu-bar');
  mainMeter.wrap.dataset.inactive = 'true';
  heroTop.append(playBtn, heroCopy, mainMeter.wrap);

  // Isolate Voices native switch
  const switchRow = el('label', 'hu-switch-row');
  const switchLabel = el('div', 'hu-switch-label');
  switchLabel.append(
    el('span', 'hu-switch-title', 'Isolate Voices'),
    el('span', 'hu-switch-desc', 'Strip background noise & unlock individual speaker toggles'),
  );
  const switchInput = document.createElement('input');
  switchInput.type = 'checkbox';
  switchInput.setAttribute('switch', '');
  switchInput.setAttribute('role', 'switch');
  switchInput.className = 'hu-switch-input';
  switchInput.checked = false;
  switchRow.append(switchLabel, switchInput);

  // Isolation Blend slider
  const sliderGroup = el('div', 'hu-slider-group');
  sliderGroup.dataset.disabled = 'true';
  const sliderHead = el('div', 'hu-slider-head');
  const sliderLabel = document.createElement('label');
  sliderLabel.htmlFor = 'hu-iso-blend';
  sliderLabel.textContent = 'Isolation Strength';
  const sliderVal = el('span', 'hu-slider-val', '100%');
  sliderHead.append(sliderLabel, sliderVal);

  const slider = document.createElement('input');
  slider.id = 'hu-iso-blend';
  slider.type = 'range';
  slider.className = 'hu-range';
  slider.min = '50';
  slider.max = '100';
  slider.step = '5';
  slider.value = '100';
  slider.disabled = true;
  sliderGroup.append(sliderHead, slider);

  function syncSliderCss() {
    slider.style.setProperty('--attr-min', slider.min);
    slider.style.setProperty('--attr-max', slider.max);
    slider.style.setProperty('--control-value', slider.value);
    slider.setAttribute('aria-valuetext', `${slider.value}% isolated speech`);
    sliderVal.textContent = `${slider.value}%`;
  }
  syncSliderCss();

  // Route / telemetry footer
  const routeRow = el('div', 'hu-route-row');
  const routeLeft = el('div', 'hu-route-left');
  const routeText = el('span', '', 'English · 2 voices + café');
  routeLeft.append(routeText);
  const routeMono = el('span', 'hu-route-mono', isOnnxSupported() ? 'In-browser ONNX' : 'Fallback tracks');
  routeRow.append(routeLeft, routeMono);

  heroCard.append(
    heroTop,
    el('div', 'hu-divider'),
    switchRow,
    sliderGroup,
    el('div', 'hu-divider'),
    routeRow,
  );

  // Timeline (Sample mode) / Headphone Notice (Mic mode)
  const timeline = el('div', 'hu-timeline');
  const timeCur = el('span', '', '0:00');
  const progTrack = el('div', 'hu-progress-track');
  const progFill = el('div', 'hu-progress-fill');
  progTrack.appendChild(progFill);
  const timeDur = el('span', '', '0:10');
  timeline.append(timeCur, progTrack, timeDur);

  const micNotice = el('div', 'hu-notice');
  micNotice.hidden = true;
  micNotice.textContent =
    'Put on headphones before starting Live Mic to prevent feedback. Runs the 8.3 MB ONNX model locally in your browser - no audio leaves your device.';

  leftPane.append(heroCard, timeline, micNotice);

  // Right: In the Room Speaker Cards
  const sectionHead = el('div', 'hu-section-head');
  sectionHead.append(
    el('span', 'hu-section-kicker', 'In the Room'),
    el('span', 'hu-section-hint', 'Toggle speakers to solo or mix'),
  );

  const voiceGrid = el('div', 'hu-voice-grid');

  // All Voices (mix both) card
  const allCard = el('button', 'hu-voice-card hu-span-2');
  allCard.type = 'button';
  allCard.setAttribute('aria-pressed', 'true');
  const allLeft = el('div', 'hu-vc-top');
  const allAvatar = el('div', 'hu-avatar');
  allAvatar.style.background = 'linear-gradient(135deg, #2dd4bf, #0d9488)';
  allAvatar.innerHTML =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 12h2m4-6v12m4-9v6m4-4v2m4-1h-2"/></svg>';
  const allText = el('div');
  const allName = el('div', 'hu-vc-name', 'All Voices (Mix Both)');
  const allSub = el('div', 'hu-vc-meta', 'Enable Isolate to denoise');
  allText.append(allName, allSub);
  allLeft.append(allAvatar, allText);
  const allCheck = el('span', 'hu-check');
  allCheck.innerHTML = checkSvg();
  allCard.append(allLeft, allCheck);

  function buildSpeakerCard(label, initials, gradient) {
    const card = el('button', 'hu-voice-card');
    card.type = 'button';
    card.setAttribute('aria-pressed', 'true');

    const top = el('div', 'hu-vc-top');
    const avatar = el('div', 'hu-avatar', initials);
    avatar.style.background = gradient;
    const chk = el('span', 'hu-check');
    chk.innerHTML = checkSvg();
    top.append(avatar, chk);

    const body = el('div');
    const nameEl = el('div', 'hu-vc-name', label);
    const meta = el('div', 'hu-vc-meta');
    const mini = makeBars(3, 'hu-mini-bars', 'hu-mini-bar');
    const metaText = el('span', '', 'Male · Standby');
    meta.append(mini.wrap, metaText);
    body.append(nameEl, meta);

    card.append(top, body);
    return { card, avatar, meta, metaText, mini };
  }

  const spk1 = buildSpeakerCard('Speaker 1', 'S1', 'linear-gradient(135deg, #38bdf8, #0284c7)');
  const spk2 = buildSpeakerCard('Speaker 2', 'S2', 'linear-gradient(135deg, #a78bfa, #7c3aed)');

  voiceGrid.append(allCard, spk1.card, spk2.card);
  rightPane.append(sectionHead, voiceGrid);

  grid.append(leftPane, rightPane);
  root.append(topbar, grid);

  // --- Audio Helpers ---
  function ensureAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  }

  async function fetchAudioBuffer(ctx, url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }

  async function loadMixBuffer(lang) {
    if (sampleBuffers[lang]?.mix) return sampleBuffers[lang];
    const ctx = ensureAudioCtx();
    busyStatus = lang === 'bg' ? 'Loading Bulgarian audio...' : 'Loading English audio...';
    updateUi();
    try {
      const mix = await fetchAudioBuffer(ctx, `${assetBase}/demo_${lang}_mix.wav?rev=4`);
      sampleBuffers[lang] = sampleBuffers[lang] || { mix, s1: null, s2: null, source: null, avgMs: 0 };
      sampleBuffers[lang].mix = mix;
      timeDur.textContent = fmtTime(Math.round(mix.duration));
      return sampleBuffers[lang];
    } finally {
      busyStatus = null;
      updateUi();
    }
  }

  /**
   * Produces the two separated speaker tracks for `lang`:
   * 1) Runs our 8.3 MB INT8 ONNX model locally in the browser when supported.
   * 2) Automatically falls back to the pre-generated WAV tracks if ONNX / WASM fails.
   */
  async function ensureSeparatedStems(lang) {
    if (sampleBuffers[lang]?.s1 && sampleBuffers[lang]?.s2) return sampleBuffers[lang];
    if (stemJobs[lang]) return stemJobs[lang];

    const ctx = ensureAudioCtx();
    stemJobs[lang] = (async () => {
      const entry = await loadMixBuffer(lang);
      if (entry.s1 && entry.s2) return entry;
      if (isOnnxSupported()) {
        try {
          const mono = entry.mix.getChannelData(0);
          const mix16k = downsampleTo16k(mono, entry.mix.sampleRate);
          const res = await onnxEngine.separateClip(mix16k, (msg) => {
            if (mode === lang) {
              busyStatus = msg;
              updateUi();
            }
          });
          entry.s1 = float32ToAudioBuffer(ctx, res.stems[0]);
          entry.s2 = float32ToAudioBuffer(ctx, res.stems[1]);
          entry.source = 'onnx';
          entry.avgMs = Math.round(res.avgWindowMs);
          return entry;
        } catch {
          // Graceful fallback to hardcoded separated WAV files below
        }
      }

      if (mode === lang) {
        busyStatus = 'Loading fallback tracks...';
        updateUi();
      }
      const [s1, s2] = await Promise.all([
        fetchAudioBuffer(ctx, `${assetBase}/demo_${lang}_speaker1.wav?rev=4`),
        fetchAudioBuffer(ctx, `${assetBase}/demo_${lang}_speaker2.wav?rev=4`),
      ]);
      entry.s1 = s1;
      entry.s2 = s2;
      entry.source = 'fallback';
      return entry;
    })().finally(() => {
      delete stemJobs[lang];
      if (mode === lang) {
        busyStatus = null;
        updateUi();
      }
    });

    return stemJobs[lang];
  }

  function applySampleGains() {
    if (!sampleNodes || !audioCtx) return;
    const now = audioCtx.currentTime;
    const tau = 0.025;
    const hasStems = Boolean(sampleNodes.g1 && sampleNodes.g2);
    if (!isolate || !hasStems) {
      sampleNodes.gMix.gain.setTargetAtTime(1.0, now, tau);
      if (sampleNodes.g1) sampleNodes.g1.gain.setTargetAtTime(0.0, now, tau);
      if (sampleNodes.g2) sampleNodes.g2.gain.setTargetAtTime(0.0, now, tau);
      return;
    }
    const isoW = isolationBlend;
    const ambW = 1.0 - isoW;
    const bothOn = speakerEnabled[0] && speakerEnabled[1];
    const stemScale = bothOn ? 0.82 : 1.05;
    sampleNodes.gMix.gain.setTargetAtTime(ambW, now, tau);
    sampleNodes.g1.gain.setTargetAtTime(speakerEnabled[0] ? isoW * stemScale : 0.0, now, tau);
    sampleNodes.g2.gain.setTargetAtTime(speakerEnabled[1] ? isoW * stemScale : 0.0, now, tau);
  }

  function stopSamplePlayback() {
    if (sampleNodes) {
      const activeBufs = sampleBuffers[sampleNodes.lang];
      if (audioCtx && activeBufs?.mix) {
        const elapsed = audioCtx.currentTime - sampleStartCtxTime;
        sampleOffsetSec = (sampleOffsetSec + elapsed) % activeBufs.mix.duration;
      }
      for (const src of [sampleNodes.srcMix, sampleNodes.src1, sampleNodes.src2]) {
        if (!src) continue;
        try {
          src.stop();
        } catch {
          // ignore
        }
      }
      sampleNodes = null;
    }
  }

  function mountSampleGraph(lang, bufs) {
    const ctx = ensureAudioCtx();
    stopSamplePlayback();

    const makeTrack = (buf) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);
      return { src, gain, analyser };
    };

    const tMix = makeTrack(bufs.mix);
    const t1 = bufs.s1 ? makeTrack(bufs.s1) : null;
    const t2 = bufs.s2 ? makeTrack(bufs.s2) : null;

    const startAt = ctx.currentTime + 0.02;
    const offset = sampleOffsetSec % bufs.mix.duration;
    tMix.src.start(startAt, offset);
    if (t1) t1.src.start(startAt, offset);
    if (t2) t2.src.start(startAt, offset);
    sampleStartCtxTime = startAt;

    sampleNodes = {
      lang,
      srcMix: tMix.src,
      src1: t1?.src || null,
      src2: t2?.src || null,
      gMix: tMix.gain,
      g1: t1?.gain || null,
      g2: t2?.gain || null,
      aMix: tMix.analyser,
      a1: t1?.analyser || null,
      a2: t2?.analyser || null,
    };
    applySampleGains();
  }

  async function startSamplePlayback(lang) {
    const bufs = await loadMixBuffer(lang);
    mountSampleGraph(lang, bufs);

    // Kick off in-browser ONNX separation right away so stems are ready as soon
    // as Isolate is toggled (or hot-swap them seamlessly if Isolate is already on).
    void ensureSeparatedStems(lang)
      .then((ready) => {
        if (playing && mode === lang && sampleNodes && (!sampleNodes.g1 || !sampleNodes.g2)) {
          mountSampleGraph(lang, ready);
        }
      })
      .catch(() => {
        // Fallback already attempted inside ensureSeparatedStems
      });
  }

  // --- Live Microphone ONNX Mode ---
  function stopMic() {
    micRunning = false;
    if (micProcessor) {
      micProcessor.disconnect();
      micProcessor = null;
    }
    if (micStream) {
      for (const t of micStream.getTracks()) t.stop();
      micStream = null;
    }
    micAcc = [];
    micLiveLevel = 0;
    micStemLevels = [0, 0];
  }

  async function startMic() {
    const ctx = ensureAudioCtx();
    if (!navigator.mediaDevices?.getUserMedia) {
      busyStatus = null;
      statusPill.textContent = 'Mic unavailable';
      return false;
    }
    try {
      busyStatus = 'Requesting mic...';
      updateUi();
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      await onnxEngine.ensureLoaded((msg) => {
        busyStatus = msg;
        updateUi();
      });
      busyStatus = null;
    } catch (err) {
      busyStatus = null;
      statusPill.textContent = err?.message || 'Mic unavailable';
      stopMic();
      return false;
    }

    const src = ctx.createMediaStreamSource(micStream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    src.connect(proc);
    proc.connect(silentGain);
    silentGain.connect(ctx.destination);

    micWinBuf = new Float32Array(WIN_SAMPLES);
    micAcc = [];
    micPlayCursor = ctx.currentTime + 0.12;
    micRunning = true;

    proc.onaudioprocess = (ev) => {
      if (!micRunning) return;
      const inMono = ev.inputBuffer.getChannelData(0);
      const chunk16 = downsampleTo16k(inMono, ctx.sampleRate);
      let sq = 0;
      for (let i = 0; i < chunk16.length; i++) {
        micAcc.push(chunk16[i]);
        sq += chunk16[i] * chunk16[i];
      }
      micLiveLevel = Math.min(1, Math.sqrt(sq / Math.max(1, chunk16.length)) * 8);

      if (micAcc.length >= HOP_SAMPLES && !micBusy) {
        if (micAcc.length > HOP_SAMPLES * 2) {
          micAcc = micAcc.slice(micAcc.length - HOP_SAMPLES);
        }
        const hop = new Float32Array(micAcc.splice(0, HOP_SAMPLES));
        micWinBuf.copyWithin(0, HOP_SAMPLES);
        micWinBuf.set(hop, WIN_SAMPLES - HOP_SAMPLES);

        if (!isolate) {
          scheduleMicAudio(ctx, hop);
          micStemLevels = [micLiveLevel, micLiveLevel * 0.4];
          return;
        }

        micBusy = true;
        const winCopy = new Float32Array(micWinBuf);
        onnxEngine
          .separateWindow(winCopy)
          .then(({ stems, latencyMs }) => {
            micBusy = false;
            if (!micRunning) return;
            micLastLatency = latencyMs;
            routeMono.textContent = `${Math.round(latencyMs)} ms · ONNX`;

            const start = WIN_SAMPLES - HOP_SAMPLES;
            const outHop = new Float32Array(HOP_SAMPLES);
            let e0 = 0;
            let e1 = 0;
            const isoW = isolationBlend;
            const ambW = 1.0 - isoW;
            for (let i = 0; i < HOP_SAMPLES; i++) {
              const v0 = stems[0][start + i];
              const v1 = stems[1][start + i];
              e0 += v0 * v0;
              e1 += v1 * v1;
              const sel = (speakerEnabled[0] ? v0 : 0) + (speakerEnabled[1] ? v1 : 0);
              outHop[i] = Math.max(-0.95, Math.min(0.95, (isoW * sel + ambW * hop[i]) * 1.6));
            }
            micStemLevels = [
              Math.min(1, Math.sqrt(e0 / HOP_SAMPLES) * 8),
              Math.min(1, Math.sqrt(e1 / HOP_SAMPLES) * 8),
            ];
            scheduleMicAudio(ctx, outHop);
          })
          .catch(() => {
            micBusy = false;
          });
      }
    };

    micProcessor = proc;
    return true;
  }

  function scheduleMicAudio(ctx, pcm16k) {
    const ab = ctx.createBuffer(1, pcm16k.length, MODEL_SR);
    ab.getChannelData(0).set(pcm16k);
    const node = ctx.createBufferSource();
    node.buffer = ab;
    node.connect(ctx.destination);
    const now = ctx.currentTime;
    if (micPlayCursor < now + 0.02 || micPlayCursor > now + 0.8) {
      micPlayCursor = now + 0.06;
    }
    node.start(micPlayCursor);
    micPlayCursor += pcm16k.length / MODEL_SR;
  }

  // --- UI Sync ---
  function updateUi() {
    playBtn.dataset.playing = String(playing);
    playBtn.innerHTML = playIconSvg(playing);
    playBtn.setAttribute('aria-label', playing ? 'Pause audio' : 'Play audio');
    liveDot.dataset.live = String(playing);
    mainMeter.wrap.dataset.inactive = String(!playing);

    heroStateText.textContent = playing ? (mode === 'mic' ? 'Live Listening' : 'Playing') : 'Paused';

    const both = speakerEnabled[0] && speakerEnabled[1];
    const none = !speakerEnabled[0] && !speakerEnabled[1];
    let focusCopy = 'Raw noisy room audio';
    if (isolate) {
      const hasStems = mode === 'mic' || Boolean(sampleBuffers[mode]?.s1 && sampleBuffers[mode]?.s2);
      if (!hasStems && busyStatus) focusCopy = 'Separating voices in browser...';
      else if (both) focusCopy = 'Isolated · Both speakers';
      else if (speakerEnabled[0]) focusCopy = 'Isolated · Speaker 1 solo';
      else if (speakerEnabled[1]) focusCopy = 'Isolated · Speaker 2 solo';
      else focusCopy = 'Isolated · All muted';
    }
    heroSummary.textContent = playing
      ? focusCopy
      : mode === 'mic'
        ? 'Plug in headphones & tap play'
        : 'Tap play, then toggle Isolate';

    if (busyStatus) {
      statusPill.textContent = busyStatus;
    } else if (playing) {
      statusPill.textContent = isolate
        ? both
          ? 'Isolated · Both'
          : speakerEnabled[0]
            ? 'Isolated · S1'
            : speakerEnabled[1]
              ? 'Isolated · S2'
              : 'Isolated · Muted'
        : mode === 'bg'
          ? 'Raw Mix · BG'
          : mode === 'en'
            ? 'Raw Mix · EN'
            : 'Live Mic · Raw';
    } else {
      statusPill.textContent =
        mode === 'mic'
          ? 'Ready · Live Mic'
          : mode === 'bg'
            ? 'Ready · Български'
            : 'Ready · English';
    }

    switchInput.checked = isolate;
    slider.disabled = !isolate;
    sliderGroup.dataset.disabled = String(!isolate);

    btnModeEn.setAttribute('aria-pressed', String(mode === 'en'));
    btnModeBg.setAttribute('aria-pressed', String(mode === 'bg'));
    btnModeMic.setAttribute('aria-pressed', String(mode === 'mic'));
    timeline.hidden = mode === 'mic';
    micNotice.hidden = mode !== 'mic';
    routeText.textContent =
      mode === 'mic'
        ? 'Mic → Headphones (ONNX)'
        : mode === 'bg'
          ? 'Bulgarian · 2 voices + café'
          : 'English · 2 voices + café';

    if (mode === 'mic') {
      routeMono.textContent = micLastLatency ? `${Math.round(micLastLatency)} ms · ONNX` : '8.3 MB ONNX';
    } else {
      const buf = sampleBuffers[mode];
      if (buf?.source === 'onnx') {
        routeMono.textContent = `ONNX · ${buf.avgMs} ms/win`;
      } else if (buf?.source === 'fallback') {
        routeMono.textContent = 'Fallback tracks';
      } else {
        routeMono.textContent = isOnnxSupported() ? 'In-browser ONNX' : 'Fallback tracks';
      }
    }

    allCard.setAttribute('aria-pressed', String(isolate && both));
    spk1.card.setAttribute('aria-pressed', String(isolate && speakerEnabled[0]));
    spk2.card.setAttribute('aria-pressed', String(isolate && speakerEnabled[1]));

    const p1 = mode === 'mic' ? '' : 'Male · ';
    const p2 = mode === 'mic' ? '' : 'Female · ';
    spk1.metaText.textContent = !isolate
      ? `${p1}Standby`
      : speakerEnabled[0]
        ? `${p1}Active`
        : `${p1}Muted`;
    spk2.metaText.textContent = !isolate
      ? `${p2}Standby`
      : speakerEnabled[1]
        ? `${p2}Active`
        : `${p2}Muted`;

    if (none && isolate) {
      allSub.textContent = 'Tap to restore both voices';
    } else {
      allSub.textContent = isolate
        ? 'Hear both isolated voices'
        : 'Enable Isolate to denoise';
    }
  }

  function animateMeters() {
    let mainLvl = 0;
    let l1 = 0;
    let l2 = 0;

    const activeBufs = sampleNodes ? sampleBuffers[sampleNodes.lang] : null;
    if (playing && mode !== 'mic' && sampleNodes && audioCtx && activeBufs?.mix) {
      const rMix = rmsFromAnalyser(sampleNodes.aMix, analyserBuf);
      const r1 = rmsFromAnalyser(sampleNodes.a1, analyserBuf);
      const r2 = rmsFromAnalyser(sampleNodes.a2, analyserBuf);
      l1 = sampleNodes.a1 ? Math.min(1, r1 * 5.2) : Math.min(1, rMix * 3.5);
      l2 = sampleNodes.a2 ? Math.min(1, r2 * 5.2) : Math.min(1, rMix * 3.5);
      mainLvl =
        isolate && sampleNodes.a1 && sampleNodes.a2
          ? Math.min(1, (speakerEnabled[0] ? l1 : 0) * 0.7 + (speakerEnabled[1] ? l2 : 0) * 0.7)
          : Math.min(1, rMix * 5.2);

      const dur = activeBufs.mix.duration;
      const cur = (sampleOffsetSec + (audioCtx.currentTime - sampleStartCtxTime)) % dur;
      progFill.style.width = `${((cur / dur) * 100).toFixed(1)}%`;
      timeCur.textContent = fmtTime(Math.min(Math.floor(cur), Math.floor(dur)));
    } else if (playing && mode === 'mic') {
      mainLvl = micLiveLevel;
      l1 = micStemLevels[0];
      l2 = micStemLevels[1];
    }

    const weights = [0.55, 0.88, 1.0, 0.8, 0.5];
    mainMeter.bars.forEach((b, i) => {
      const h = playing ? Math.max(4, Math.round(mainLvl * 24 * weights[i])) : 5;
      b.style.height = `${h}px`;
    });

    const updateSpkVisual = (spk, lvl, on) => {
      const active = playing && (!isolate || on) && lvl > 0.14;
      spk.avatar.dataset.speaking = String(active);
      spk.meta.dataset.speaking = String(active);
      spk.mini.bars.forEach((b, i) => {
        const w = i === 1 ? 1.0 : 0.65;
        b.style.height = `${active ? Math.max(3, Math.round(lvl * 11 * w)) : 3}px`;
      });
    };
    updateSpkVisual(spk1, l1, speakerEnabled[0]);
    updateSpkVisual(spk2, l2, speakerEnabled[1]);

    if (playing) {
      rafId = requestAnimationFrame(animateMeters);
    } else {
      rafId = null;
    }
  }

  function startRaf() {
    if (!rafId) rafId = requestAnimationFrame(animateMeters);
  }

  async function ensureStemsIfNeeded() {
    if (mode === 'mic' || !isolate) return;
    const lang = mode;
    const ready = await ensureSeparatedStems(lang);
    if (playing && mode === lang && sampleNodes && (!sampleNodes.g1 || !sampleNodes.g2)) {
      mountSampleGraph(lang, ready);
    }
    applySampleGains();
    updateUi();
  }

  // --- Event Listeners ---
  playBtn.addEventListener('click', async () => {
    if (playing) {
      playing = false;
      stopSamplePlayback();
      stopMic();
      updateUi();
      return;
    }
    if (mode !== 'mic') {
      try {
        await startSamplePlayback(mode);
        playing = true;
        updateUi();
        startRaf();
      } catch (err) {
        statusPill.textContent = err?.message || 'Audio load error';
      }
    } else {
      const ok = await startMic();
      playing = ok;
      updateUi();
      if (ok) startRaf();
    }
  });

  switchInput.addEventListener('change', () => {
    isolate = switchInput.checked;
    applySampleGains();
    updateUi();
    void ensureStemsIfNeeded();
  });

  slider.addEventListener('input', () => {
    isolationBlend = Number(slider.value) / 100;
    syncSliderCss();
    applySampleGains();
  });

  allCard.addEventListener('click', () => {
    isolate = true;
    speakerEnabled = [true, true];
    applySampleGains();
    updateUi();
    void ensureStemsIfNeeded();
  });

  function handleSpeakerToggle(idx) {
    if (!isolate) {
      isolate = true;
      speakerEnabled = idx === 0 ? [true, false] : [false, true];
    } else {
      speakerEnabled[idx] = !speakerEnabled[idx];
    }
    applySampleGains();
    updateUi();
    void ensureStemsIfNeeded();
  }

  spk1.card.addEventListener('click', () => handleSpeakerToggle(0));
  spk2.card.addEventListener('click', () => handleSpeakerToggle(1));

  async function switchSampleLang(nextLang) {
    if (mode === nextLang) return;
    const wasPlaying = playing && mode !== 'mic';
    stopMic();
    stopSamplePlayback();
    sampleOffsetSec = 0;
    progFill.style.width = '0%';
    timeCur.textContent = '0:00';
    mode = nextLang;
    if (wasPlaying) {
      try {
        await startSamplePlayback(nextLang);
        playing = true;
        updateUi();
        startRaf();
      } catch (err) {
        playing = false;
        statusPill.textContent = err?.message || 'Audio load error';
        updateUi();
      }
    } else {
      playing = false;
      updateUi();
    }
  }

  btnModeEn.addEventListener('click', () => void switchSampleLang('en'));
  btnModeBg.addEventListener('click', () => void switchSampleLang('bg'));

  btnModeMic.addEventListener('click', () => {
    if (mode === 'mic') return;
    playing = false;
    stopSamplePlayback();
    mode = 'mic';
    updateUi();
  });

  updateUi();
}
