/**
 * Interactive Voice Isolation Landscape Demo for blog.mgechev.com
 * - Pre-recorded Mode (EN / BG): loads the 8.3 MB INT8 ONNX model inside a dedicated
 *   Web Worker and separates the noisy audio tracks locally on-device. Controls stay
 *   disabled until the tracks are ready. Automatically falls back to pre-separated
 *   WAV files if the device cannot run ONNX Runtime Web.
 * - Live Mic Mode: real-time in-browser ONNX separation (requires headphones).
 */

import {
  BrowserHearUsEngine,
  HOP_SAMPLES,
  MODEL_SR,
  WIN_SAMPLES,
  downsampleTo16k,
  isOnnxSupported,
} from './hearus-onnx.js?rev=5';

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

/**
 * Pure-JS 16-bit PCM WAV parser (works before any user gesture on iOS Safari
 * without needing AudioContext.decodeAudioData).
 */
function parsePcm16Wav(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  let sampleRate = MODEL_SR;
  let numChannels = 1;
  let offset = 12;
  let dataOffset = 44;
  let dataLength = arrayBuffer.byteLength - 44;

  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
    } else if (id === 'data') {
      dataOffset = offset + 8;
      dataLength = Math.min(size, view.byteLength - dataOffset);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  const totalFrames = Math.floor(dataLength / (2 * numChannels));
  const pcm = new Float32Array(totalFrames);
  let p = dataOffset;
  for (let i = 0; i < totalFrames; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += view.getInt16(p, true) / 32768.0;
      p += 2;
    }
    pcm[i] = sum / numChannels;
  }
  return { pcm: downsampleTo16k(pcm, sampleRate), sampleRate: MODEL_SR, duration: totalFrames / sampleRate };
}

async function fetchPcm16Wav(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}`);
  return parsePcm16Wav(await res.arrayBuffer());
}

function pcmToAudioBuffer(ctx, pcm16k) {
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
  let busyStatus = null; // Non-null while loading/separating
  let onnxUnavailable = !isOnnxSupported();

  // Prepared PCM tracks per language (decoded in pure JS, ready before user taps Play)
  // { en?: { mixPcm, s1Pcm, s2Pcm, duration, source: 'onnx'|'fallback', avgMs, mixBuf?, s1Buf?, s2Buf? } }
  const sampleData = {};
  const prepJobs = {};
  const prepProgress = {}; // Latest progress message per language (for silent background pre-separation)

  // Web Audio graph (created only inside user click handler for iOS Safari)
  let audioCtx = null;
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
  root.dataset.loading = 'false';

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

  const statusPill = el('span', 'hu-status-pill', 'Loading model...');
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
  const heroStateText = el('span', '', 'Loading');
  const liveDot = el('span', 'hu-live-dot');
  liveDot.dataset.live = 'false';
  heroState.append(heroStateText, liveDot);
  const heroSummary = el('div', 'hu-hero-summary', 'Loading voice isolation model...');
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
  const routeMono = el('span', 'hu-route-mono', onnxUnavailable ? 'Fallback tracks' : 'In-browser ONNX');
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
  allCard.setAttribute('aria-pressed', 'false');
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
    card.setAttribute('aria-pressed', 'false');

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

  // --- Model & Track Preparation (lazily triggered on Play) ---
  function isAudioReady() {
    if (mode === 'mic') return !busyStatus && !onnxUnavailable && micRunning;
    return !busyStatus && Boolean(sampleData[mode]?.s1Pcm && sampleData[mode]?.s2Pcm);
  }

  async function prepareSampleLanguage(lang, { silent = false } = {}) {
    if (sampleData[lang]?.s1Pcm && sampleData[lang]?.s2Pcm) {
      if (!silent && mode === lang) {
        busyStatus = null;
        updateUi();
      }
      return sampleData[lang];
    }

    // If a background pre-separation job is already running for this language,
    // simply attach to its progress and wait for it instead of restarting.
    if (prepJobs[lang]) {
      if (!silent && mode === lang) {
        busyStatus = prepProgress[lang] || 'Separating audio...';
        updateUi();
      }
      try {
        return await prepJobs[lang];
      } finally {
        if (!silent && mode === lang && sampleData[lang]?.s1Pcm) {
          busyStatus = null;
          updateUi();
        }
      }
    }

    const setLangProgress = (msg) => {
      prepProgress[lang] = msg;
      if (mode === lang && (!silent || busyStatus !== null)) {
        busyStatus = msg;
        updateUi();
      }
    };

    if (!silent && mode === lang) {
      busyStatus = onnxEngine.ready
        ? lang === 'bg'
          ? 'Separating Bulgarian...'
          : 'Separating English...'
        : 'Loading 8.3 MB model...';
      updateUi();
    }

    prepJobs[lang] = (async () => {
      const mixWav = await fetchPcm16Wav(`${assetBase}/demo_${lang}_mix.wav?rev=4`);
      if (mode === lang) timeDur.textContent = fmtTime(Math.round(mixWav.duration));

      if (!onnxUnavailable) {
        try {
          const res = await onnxEngine.separateClip(mixWav.pcm, (msg) => {
            setLangProgress(msg);
          });
          sampleData[lang] = {
            mixPcm: mixWav.pcm,
            s1Pcm: res.stems[0],
            s2Pcm: res.stems[1],
            duration: mixWav.duration,
            source: 'onnx',
            avgMs: Math.round(res.avgWindowMs),
          };
          return sampleData[lang];
        } catch {
          // Device cannot run ONNX cleanly -> mark unavailable and use pre-separated fallback tracks
          onnxUnavailable = true;
        }
      }

      setLangProgress('Loading fallback tracks...');
      const [w1, w2] = await Promise.all([
        fetchPcm16Wav(`${assetBase}/demo_${lang}_speaker1.wav?rev=4`),
        fetchPcm16Wav(`${assetBase}/demo_${lang}_speaker2.wav?rev=4`),
      ]);
      sampleData[lang] = {
        mixPcm: mixWav.pcm,
        s1Pcm: w1.pcm,
        s2Pcm: w2.pcm,
        duration: mixWav.duration,
        source: 'fallback',
        avgMs: 0,
      };
      return sampleData[lang];
    })()
      .catch((err) => {
        if (!silent && mode === lang) {
          busyStatus = err?.message || 'Load failed';
          updateUi();
        }
        throw err;
      })
      .finally(() => {
        delete prepJobs[lang];
        delete prepProgress[lang];
        if (mode === lang && sampleData[lang]?.s1Pcm) {
          busyStatus = null;
          updateUi();
        }
      });

    const result = await prepJobs[lang];

    // Once the active language finishes, silently pre-separate the other language in the
    // background worker using the already-loaded ONNX model so switching tabs is instant.
    const otherLang = lang === 'en' ? 'bg' : 'en';
    if (!sampleData[otherLang]?.s1Pcm && !prepJobs[otherLang]) {
      void prepareSampleLanguage(otherLang, { silent: true }).catch(() => {});
    }
    return result;
  }

  // --- Web Audio Playback (initialized strictly inside user gesture for iOS Safari) ---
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

  function applySampleGains() {
    if (!sampleNodes || !audioCtx) return;
    const now = audioCtx.currentTime;
    const tau = 0.025;
    if (!isolate) {
      sampleNodes.gMix.gain.setTargetAtTime(1.0, now, tau);
      sampleNodes.g1.gain.setTargetAtTime(0.0, now, tau);
      sampleNodes.g2.gain.setTargetAtTime(0.0, now, tau);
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
      const entry = sampleData[sampleNodes.lang];
      if (audioCtx && entry) {
        const elapsed = audioCtx.currentTime - sampleStartCtxTime;
        sampleOffsetSec = (sampleOffsetSec + elapsed) % entry.duration;
      }
      for (const src of [sampleNodes.srcMix, sampleNodes.src1, sampleNodes.src2]) {
        try {
          src.stop();
        } catch {
          // ignore
        }
      }
      sampleNodes = null;
    }
  }

  function startSamplePlayback(lang) {
    const entry = sampleData[lang];
    if (!entry?.s1Pcm || !entry?.s2Pcm) return false;
    const ctx = ensureAudioCtx();
    stopSamplePlayback();

    if (!entry.mixBuf) {
      entry.mixBuf = pcmToAudioBuffer(ctx, entry.mixPcm);
      entry.s1Buf = pcmToAudioBuffer(ctx, entry.s1Pcm);
      entry.s2Buf = pcmToAudioBuffer(ctx, entry.s2Pcm);
    }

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

    const tMix = makeTrack(entry.mixBuf);
    const t1 = makeTrack(entry.s1Buf);
    const t2 = makeTrack(entry.s2Buf);

    const startAt = ctx.currentTime + 0.02;
    const offset = sampleOffsetSec % entry.duration;
    tMix.src.start(startAt, offset);
    t1.src.start(startAt, offset);
    t2.src.start(startAt, offset);
    sampleStartCtxTime = startAt;

    sampleNodes = {
      lang,
      srcMix: tMix.src,
      src1: t1.src,
      src2: t2.src,
      gMix: tMix.gain,
      g1: t1.gain,
      g2: t2.gain,
      aMix: tMix.analyser,
      a1: t1.analyser,
      a2: t2.analyser,
    };
    applySampleGains();
    return true;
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
    if (onnxUnavailable) {
      statusPill.textContent = 'ONNX unsupported here';
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      statusPill.textContent = 'Mic requires HTTPS/localhost';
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
    const loading = Boolean(busyStatus);
    const audioReady = isAudioReady();
    const micBlocked = mode === 'mic' && onnxUnavailable;

    root.dataset.loading = String(loading);

    // Play & tabs stay enabled before load (to lazily trigger model loading),
    // while isolation/speaker controls stay disabled until the model & tracks are ready.
    playBtn.disabled = loading || micBlocked;
    btnModeEn.disabled = loading;
    btnModeBg.disabled = loading;
    btnModeMic.disabled = loading;

    const lockIsoControls = loading || !audioReady;
    switchInput.disabled = lockIsoControls;
    slider.disabled = lockIsoControls || !isolate;
    sliderGroup.dataset.disabled = String(lockIsoControls || !isolate);
    allCard.disabled = lockIsoControls;
    spk1.card.disabled = lockIsoControls;
    spk2.card.disabled = lockIsoControls;

    playBtn.dataset.playing = String(playing);
    playBtn.innerHTML = playIconSvg(playing);
    playBtn.setAttribute('aria-label', playing ? 'Pause audio' : 'Play audio');
    liveDot.dataset.live = String(playing);
    mainMeter.wrap.dataset.inactive = String(!playing);

    if (loading) {
      heroStateText.textContent = onnxEngine.ready ? 'Separating...' : 'Loading...';
    } else if (micBlocked) {
      heroStateText.textContent = 'Unavailable';
    } else {
      heroStateText.textContent = playing ? (mode === 'mic' ? 'Live Listening' : 'Playing') : 'Paused';
    }

    const both = speakerEnabled[0] && speakerEnabled[1];
    const none = !speakerEnabled[0] && !speakerEnabled[1];
    let focusCopy = 'Raw noisy room audio';
    if (isolate) {
      if (both) focusCopy = 'Isolated · Both speakers';
      else if (speakerEnabled[0]) focusCopy = 'Isolated · Speaker 1 solo';
      else if (speakerEnabled[1]) focusCopy = 'Isolated · Speaker 2 solo';
      else focusCopy = 'Isolated · All muted';
    }

    if (loading) {
      heroSummary.textContent = busyStatus;
    } else if (micBlocked) {
      heroSummary.textContent = 'ONNX unavailable on this browser';
    } else if (playing) {
      heroSummary.textContent = focusCopy;
    } else if (mode === 'mic') {
      heroSummary.textContent = 'Plug in headphones & tap play';
    } else {
      heroSummary.textContent = audioReady
        ? 'Tap play, then toggle Isolate'
        : onnxEngine.ready
          ? 'Tap play to separate & start'
          : 'Tap play to load model & start';
    }

    if (busyStatus) {
      statusPill.textContent = busyStatus;
    } else if (mode === 'mic' && onnxUnavailable) {
      statusPill.textContent = 'ONNX unavailable';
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
    btnModeEn.setAttribute('aria-pressed', String(mode === 'en'));
    btnModeBg.setAttribute('aria-pressed', String(mode === 'bg'));
    btnModeMic.setAttribute('aria-pressed', String(mode === 'mic'));
    timeline.hidden = mode === 'mic';
    micNotice.hidden = mode !== 'mic';
    micNotice.textContent = onnxUnavailable
      ? 'This browser could not initialize the local ONNX runtime for Live Mic. Pre-recorded English and Bulgarian demos use pre-separated fallback tracks.'
      : 'Put on headphones before starting Live Mic to prevent feedback. Runs the 8.3 MB ONNX model locally in your browser - no audio leaves your device.';

    routeText.textContent =
      mode === 'mic'
        ? 'Mic → Headphones (ONNX)'
        : mode === 'bg'
          ? 'Bulgarian · 2 voices + café'
          : 'English · 2 voices + café';

    if (mode === 'mic') {
      routeMono.textContent = onnxUnavailable
        ? 'Unavailable'
        : micLastLatency
          ? `${Math.round(micLastLatency)} ms · ONNX`
          : '8.3 MB ONNX';
    } else {
      const entry = sampleData[mode];
      if (entry?.source === 'onnx') {
        routeMono.textContent = `ONNX · ${entry.avgMs} ms/win`;
      } else if (entry?.source === 'fallback') {
        routeMono.textContent = 'Fallback tracks';
      } else {
        routeMono.textContent = onnxUnavailable ? 'Fallback tracks' : 'In-browser ONNX';
      }
    }

    allCard.setAttribute('aria-pressed', String(!lockIsoControls && isolate && both));
    spk1.card.setAttribute('aria-pressed', String(!lockIsoControls && isolate && speakerEnabled[0]));
    spk2.card.setAttribute('aria-pressed', String(!lockIsoControls && isolate && speakerEnabled[1]));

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

    const entry = sampleNodes ? sampleData[sampleNodes.lang] : null;
    if (playing && mode !== 'mic' && sampleNodes && audioCtx && entry) {
      const rMix = rmsFromAnalyser(sampleNodes.aMix, analyserBuf);
      const r1 = rmsFromAnalyser(sampleNodes.a1, analyserBuf);
      const r2 = rmsFromAnalyser(sampleNodes.a2, analyserBuf);
      l1 = Math.min(1, r1 * 5.2);
      l2 = Math.min(1, r2 * 5.2);
      mainLvl = isolate
        ? Math.min(1, (speakerEnabled[0] ? l1 : 0) * 0.7 + (speakerEnabled[1] ? l2 : 0) * 0.7)
        : Math.min(1, rMix * 5.2);

      const dur = entry.duration;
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

  // --- Event Listeners ---
  playBtn.addEventListener('click', async () => {
    if (busyStatus) return;
    if (playing) {
      playing = false;
      stopSamplePlayback();
      stopMic();
      updateUi();
      return;
    }
    // Unlock AudioContext synchronously inside the user tap so playback starts
    // automatically on iOS Safari once lazy model loading finishes.
    ensureAudioCtx();

    if (mode !== 'mic') {
      const lang = mode;
      try {
        if (!sampleData[lang]?.s1Pcm) {
          await prepareSampleLanguage(lang);
        }
        if (mode !== lang) return;
        const ok = startSamplePlayback(lang);
        playing = ok;
        updateUi();
        if (ok) startRaf();
      } catch {
        playing = false;
        updateUi();
      }
    } else {
      const ok = await startMic();
      playing = ok;
      updateUi();
      if (ok) startRaf();
    }
  });

  switchInput.addEventListener('change', () => {
    if (!isAudioReady()) return;
    isolate = switchInput.checked;
    applySampleGains();
    updateUi();
  });

  slider.addEventListener('input', () => {
    if (!isAudioReady()) return;
    isolationBlend = Number(slider.value) / 100;
    syncSliderCss();
    applySampleGains();
  });

  allCard.addEventListener('click', () => {
    if (!isAudioReady()) return;
    isolate = true;
    speakerEnabled = [true, true];
    applySampleGains();
    updateUi();
  });

  function handleSpeakerToggle(idx) {
    if (!isAudioReady()) return;
    if (!isolate) {
      isolate = true;
      speakerEnabled = idx === 0 ? [true, false] : [false, true];
    } else {
      speakerEnabled[idx] = !speakerEnabled[idx];
    }
    applySampleGains();
    updateUi();
  }

  spk1.card.addEventListener('click', () => handleSpeakerToggle(0));
  spk2.card.addEventListener('click', () => handleSpeakerToggle(1));

  async function switchSampleLang(nextLang) {
    if (mode === nextLang || busyStatus) return;
    const wasPlaying = playing && mode !== 'mic';
    stopMic();
    stopSamplePlayback();
    playing = false;
    sampleOffsetSec = 0;
    progFill.style.width = '0%';
    timeCur.textContent = '0:00';
    mode = nextLang;
    updateUi();
    if (wasPlaying) {
      try {
        if (!sampleData[nextLang]?.s1Pcm) {
          await prepareSampleLanguage(nextLang);
        }
        if (mode !== nextLang) return;
        const ok = startSamplePlayback(nextLang);
        playing = ok;
        updateUi();
        if (ok) startRaf();
      } catch {
        playing = false;
        updateUi();
      }
    }
  }

  btnModeEn.addEventListener('click', () => void switchSampleLang('en'));
  btnModeBg.addEventListener('click', () => void switchSampleLang('bg'));

  btnModeMic.addEventListener('click', () => {
    if (mode === 'mic' || busyStatus) return;
    playing = false;
    stopSamplePlayback();
    mode = 'mic';
    updateUi();
  });

  updateUi();
}
