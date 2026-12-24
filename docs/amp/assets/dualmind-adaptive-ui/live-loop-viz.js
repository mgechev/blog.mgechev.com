/**
 * Minimalist, frameless live visualization of DualMind:
 * [Realistic User] -> [Laptop + On-Device HMM] <-> [Gemini Flash Live]
 * Single Start/Stop button, calm 14s per morph (28s full cycle), zero outer boxes.
 */

const CYCLE_MS = 28000;

const PHASES = [
  {
    id: 'sense-s2',
    start: 0,
    end: 5800,
    uiMode: 's1',
    userState: 'analyzing',
    userCue: 'Reading fine print',
    geminiState: 'live',
    wireDir: 'none',
    toast: false,
    cursor: { x: 56, y: 54, highlight: true },
  },
  {
    id: 'req-s2',
    start: 5800,
    end: 8200,
    uiMode: 's1',
    userState: 'analyzing',
    userCue: 'P(S2) ≥ 65%',
    geminiState: 'generating',
    wireDir: 'to-gemini',
    wireLabel: '{ mode: "system2" }',
    toast: false,
    cursor: { x: 64, y: 54, highlight: true },
  },
  {
    id: 'res-s2',
    start: 8200,
    end: 10400,
    uiMode: 's1',
    userState: 'analyzing',
    userCue: 'Pre-warming next view',
    geminiState: 'done',
    wireDir: 'to-laptop',
    wireLabel: 'JSON directive',
    cursor: { x: 68, y: 42, highlight: false },
  },
  {
    id: 'hold-s2',
    start: 10400,
    end: 14000,
    uiMode: 's2',
    userState: 'analyzing',
    userCue: 'Comparing specs',
    geminiState: 'live',
    wireDir: 'none',
    toast: false,
    cursor: { x: 46, y: 74, highlight: false },
  },
  {
    id: 'sense-s1',
    start: 14000,
    end: 19800,
    uiMode: 's2',
    userState: 'browsing',
    userCue: 'Fast smooth scroll',
    geminiState: 'live',
    wireDir: 'none',
    toast: false,
    cursor: { x: 28, y: 42, highlight: false },
  },
  {
    id: 'req-s1',
    start: 19800,
    end: 22200,
    uiMode: 's2',
    userState: 'browsing',
    userCue: 'P(S1) ≥ 65%',
    geminiState: 'generating',
    wireDir: 'to-gemini',
    wireLabel: '{ mode: "system1" }',
    toast: false,
    cursor: { x: 34, y: 38, highlight: false },
  },
  {
    id: 'res-s1',
    start: 22200,
    end: 24400,
    uiMode: 's2',
    userState: 'browsing',
    userCue: 'Pre-warming next view',
    geminiState: 'done',
    wireDir: 'to-laptop',
    wireLabel: 'JSON directive',
    cursor: { x: 40, y: 36, highlight: false },
  },
  {
    id: 'hold-s1',
    start: 24400,
    end: 28000,
    uiMode: 's1',
    userState: 'browsing',
    userCue: 'Casual browsing',
    geminiState: 'live',
    wireDir: 'none',
    toast: false,
    cursor: { x: 50, y: 46, highlight: false },
  },
];

function lerp(a, b, t) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function easeInOut(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function getBeliefAt(ms) {
  if (ms < 5800) {
    const t = easeInOut(ms / 5800);
    const s2 = lerp(0.14, 0.78, t);
    const s1 = lerp(0.74, 0.08, t);
    return [s1, Math.max(0.06, 1 - s1 - s2), s2];
  }
  if (ms < 14000) return [0.08, 0.14, 0.78];
  if (ms < 19800) {
    const t = easeInOut((ms - 14000) / 5800);
    const s1 = lerp(0.1, 0.81, t);
    const s2 = lerp(0.78, 0.07, t);
    return [s1, Math.max(0.06, 1 - s1 - s2), s2];
  }
  return [0.81, 0.12, 0.07];
}

function getPhaseAt(ms) {
  return PHASES.find((p) => ms >= p.start && ms < p.end) ?? PHASES[0];
}

export function mountLiveLoopViz(root) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const qs = new URLSearchParams(window.location.search);
  const presetTime = Number(qs.get('lvTime'));
  let elapsed = Number.isFinite(presetTime) && qs.has('lvTime') ? presetTime % CYCLE_MS : 0;
  let playing = !reducedMotion && !qs.has('lvTime');
  let lastTick = performance.now();
  let rafId = null;

  root.innerHTML = buildMarkup();

  const prevBtn = root.querySelector('[data-lv-prev]');
  const toggleBtn = root.querySelector('[data-lv-toggle]');
  const nextBtn = root.querySelector('[data-lv-next]');
  const userCol = root.querySelector('[data-lv-user-card]');
  const userCueText = root.querySelector('[data-lv-user-cue]');
  const userWireDot = root.querySelector('[data-lv-user-dot]');

  const screenEl = root.querySelector('[data-lv-screen]');
  const cursorEl = root.querySelector('[data-lv-cursor]');
  const finePrintEl = root.querySelector('[data-lv-fine-print]');

  const barS1 = root.querySelector('[data-lv-bar="s1"]');
  const barBal = root.querySelector('[data-lv-bar="bal"]');
  const barS2 = root.querySelector('[data-lv-bar="s2"]');
  const valS1 = root.querySelector('[data-lv-val="s1"]');
  const valBal = root.querySelector('[data-lv-val="bal"]');
  const valS2 = root.querySelector('[data-lv-val="s2"]');
  const decisionEl = root.querySelector('[data-lv-decision]');

  const reqPacket = root.querySelector('[data-lv-req-packet]');
  const resPacket = root.querySelector('[data-lv-res-packet]');
  const wireLabelTop = root.querySelector('[data-lv-wire-top]');
  const wireLabelBot = root.querySelector('[data-lv-wire-bot]');
  const geminiCol = root.querySelector('[data-lv-gemini-card]');
  const geminiStateEl = root.querySelector('[data-lv-gemini-state]');

  function syncToggle() {
    toggleBtn.textContent = playing ? 'Stop' : 'Start';
    toggleBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
  }

  function renderFrame() {
    const phase = getPhaseAt(elapsed);
    const [pS1, pBal, pS2] = getBeliefAt(elapsed);
    const progress = (elapsed - phase.start) / Math.max(1, phase.end - phase.start);
    const smoothProg = easeInOut(progress);

    userCol.setAttribute('data-state', phase.userState);
    userCueText.textContent = phase.userCue;
    const isSensing = phase.id === 'sense-s2' || phase.id === 'sense-s1';
    userWireDot.style.opacity = isSensing ? '1' : '0.18';
    if (isSensing) {
      userWireDot.setAttribute('cx', String(Math.round(6 + ((progress * 2) % 1) * 34)));
    }

    screenEl.setAttribute('data-mode', phase.uiMode);
    const driftX = isSensing ? Math.sin(progress * Math.PI * 2) * 3.5 : 0;
    cursorEl.style.left = `${phase.cursor.x + driftX}%`;
    cursorEl.style.top = `${phase.cursor.y}%`;
    finePrintEl.classList.toggle('is-highlighted', Boolean(phase.cursor.highlight));

    barS1.style.width = `${Math.round(pS1 * 100)}%`;
    barBal.style.width = `${Math.round(pBal * 100)}%`;
    barS2.style.width = `${Math.round(pS2 * 100)}%`;
    valS1.textContent = `${Math.round(pS1 * 100)}%`;
    valBal.textContent = `${Math.round(pBal * 100)}%`;
    valS2.textContent = `${Math.round(pS2 * 100)}%`;

    if (pS2 >= 0.65) {
      decisionEl.textContent = '→ System 2';
      decisionEl.setAttribute('data-tone', 's2');
    } else if (pS1 >= 0.65) {
      decisionEl.textContent = '→ System 1';
      decisionEl.setAttribute('data-tone', 's1');
    } else {
      decisionEl.textContent = 'On-device HMM';
      decisionEl.setAttribute('data-tone', 'bal');
    }

    const sending = phase.wireDir === 'to-gemini';
    const returning = phase.wireDir === 'to-laptop';
    reqPacket.style.opacity = sending ? '1' : '0';
    resPacket.style.opacity = returning ? '1' : '0';
    if (sending) reqPacket.setAttribute('cx', String(Math.round(10 + smoothProg * 76)));
    if (returning) resPacket.setAttribute('cx', String(Math.round(86 - smoothProg * 76)));
    wireLabelTop.textContent = sending ? phase.wireLabel : 'state';
    wireLabelTop.classList.toggle('is-live', sending);
    wireLabelBot.textContent = returning ? phase.wireLabel : 'directive';
    wireLabelBot.classList.toggle('is-live', returning);

    geminiCol.setAttribute('data-state', phase.geminiState);
    if (phase.geminiState === 'generating') {
      geminiStateEl.textContent = 'Generating…';
    } else if (phase.geminiState === 'done') {
      geminiStateEl.textContent = '220 ms';
    } else {
      geminiStateEl.textContent = 'Flash Live';
    }
  }

  function tick(now) {
    const dt = Math.min(80, now - lastTick);
    lastTick = now;
    if (playing) {
      elapsed = (elapsed + dt) % CYCLE_MS;
      renderFrame();
    }
    rafId = requestAnimationFrame(tick);
  }

  function jumpPhase(delta) {
    playing = false;
    const currentIdx = Math.max(0, PHASES.findIndex((p) => elapsed >= p.start && elapsed < p.end));
    const target = PHASES[(currentIdx + delta + PHASES.length) % PHASES.length];
    elapsed = target.start + Math.min(800, Math.round((target.end - target.start) * 0.45));
    syncToggle();
    renderFrame();
  }

  prevBtn.addEventListener('click', () => jumpPhase(-1));
  nextBtn.addEventListener('click', () => jumpPhase(1));

  toggleBtn.addEventListener('click', () => {
    playing = !playing;
    lastTick = performance.now();
    syncToggle();
  });

  syncToggle();
  renderFrame();
  rafId = requestAnimationFrame(tick);

  return () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
  };
}

function buildMarkup() {
  return `
    <div class="lv-stage" data-lv-stage>
      <!-- LEFT: Expressive Editorial SVG Portrait -->
      <div class="lv-user-col" data-lv-user-card data-state="analyzing">
        <svg class="lv-face-svg" viewBox="0 0 112 116" role="img" aria-label="Expressive vector illustration of user cognitive state">
          <!-- Shoulders & minimal sweater -->
          <path d="M18 112 C22 92, 34 86, 44 84 L66 84 C78 86, 90 92, 94 112" fill="#f1f5f9" stroke="#1e293b" stroke-width="1.6" stroke-linecap="round" />
          <path d="M43 84 Q56 93 69 84" fill="none" stroke="#94a3b8" stroke-width="1.2" />
          <!-- Neck -->
          <path d="M46 74 L45 86 Q56 91 66 86 L65 74" fill="#ffffff" stroke="#1e293b" stroke-width="1.5" stroke-linejoin="round" />
          <!-- Ear (left side, 3/4 view facing right toward laptop) -->
          <path d="M32 50 C27 50, 26 60, 32 62" fill="#ffffff" stroke="#1e293b" stroke-width="1.5" stroke-linecap="round" />
          <!-- Head contour (3/4 turned gently right) -->
          <path d="M33 44 C32 25, 45 16, 61 17 C76 18, 83 30, 82 47 C81 63, 73 75, 58 77 C43 78, 34 67, 33 44 Z" fill="#ffffff" stroke="#1e293b" stroke-width="1.6" />
          <!-- Layered minimalist hair -->
          <path d="M31 46 C28 31, 36 15, 56 13 C74 12, 85 22, 84 36 C80 28, 71 25, 60 26 C49 27, 41 25, 37 33 C34 38, 35 44, 33 48 Z" fill="#1e293b" />
          <path d="M44 19 C54 15, 67 16, 76 23" fill="none" stroke="#475569" stroke-width="1.1" stroke-linecap="round" />

          <!-- Subtle warm cheek blush (visible in relaxed System 1) -->
          <ellipse class="lv-cheek" cx="46" cy="59" rx="5.5" ry="3" fill="#fdba74" />
          <ellipse class="lv-cheek" cx="75" cy="58" rx="4.5" ry="2.6" fill="#fdba74" />

          <!-- Delicate nose bridge & tip -->
          <path d="M62 44 C64 50, 66 53, 64 56 C62.5 57.5, 60 57.5, 58.5 56.5" fill="none" stroke="#1e293b" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />

          <!-- Subtle brow concentration lines (fade in for System 2) -->
          <g class="lv-furrow" stroke="#64748b" stroke-width="1.1" stroke-linecap="round">
            <line x1="59.5" y1="36.5" x2="59.5" y2="40.5" />
            <line x1="63" y1="37" x2="62.6" y2="40.5" />
          </g>

          <!-- Expressive Eyebrows -->
          <path class="lv-brow-l" d="M43 40.5 Q50 37.5 56.5 39.5" fill="none" stroke="#1e293b" stroke-width="1.75" stroke-linecap="round" />
          <path class="lv-brow-r" d="M65.5 39.5 Q71.5 37.5 77 40" fill="none" stroke="#1e293b" stroke-width="1.75" stroke-linecap="round" />

          <!-- Realistic Eyes (sclera, iris/pupil looking right, catchlight, animated upper lid) -->
          <g class="lv-eye-l">
            <path d="M44.5 47.5 Q50 44 55.5 47.5 Q50 50.5 44.5 47.5 Z" fill="#ffffff" stroke="#1e293b" stroke-width="1.3" />
            <circle class="lv-pupil" cx="51.2" cy="47.4" r="2.1" fill="#0f172a" />
            <circle cx="51.9" cy="46.7" r="0.6" fill="#ffffff" />
            <path class="lv-lid" d="M44 45.2 Q50 44.2 56 45.2" fill="none" stroke="#1e293b" stroke-width="1.5" stroke-linecap="round" />
          </g>
          <g class="lv-eye-r">
            <path d="M66 47.3 Q71 44 75.5 47.3 Q71 50.3 66 47.3 Z" fill="#ffffff" stroke="#1e293b" stroke-width="1.3" />
            <circle class="lv-pupil" cx="71.8" cy="47.2" r="2" fill="#0f172a" />
            <circle cx="72.5" cy="46.5" r="0.6" fill="#ffffff" />
            <path class="lv-lid" d="M65.5 45 Q71 44 76 45" fill="none" stroke="#1e293b" stroke-width="1.5" stroke-linecap="round" />
          </g>

          <!-- Expressive Mouth (cross-fades cleanly between relaxed smile & analytical composed mouth) -->
          <path class="lv-mouth-s1" d="M51 64.5 Q60 70.5 68.5 64" fill="none" stroke="#1e293b" stroke-width="1.65" stroke-linecap="round" />
          <path class="lv-mouth-s2" d="M52.5 65.8 Q60 64.8 67 65.8" fill="none" stroke="#1e293b" stroke-width="1.65" stroke-linecap="round" />
        </svg>
        <div class="lv-user-cue" data-lv-user-cue>Reading fine print</div>
        <svg class="lv-user-wire" viewBox="0 0 48 14" aria-hidden="true">
          <line x1="2" y1="7" x2="44" y2="7" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="3 3" />
          <circle data-lv-user-dot cx="12" cy="7" r="3" fill="#0f4c81" />
        </svg>
      </div>

      <!-- CENTER: Laptop Mockup + Minimal HMM Readout -->
      <div class="lv-laptop-col">
        <div class="lv-laptop-lid">
          <div class="lv-laptop-cam" aria-hidden="true"></div>
          <div class="lv-screen" data-lv-screen data-mode="s1">
            <div class="lv-mini-bar">
              <span class="lv-mini-brand">LUMINA</span>
              <span class="lv-mini-nav">Collection · Compare · Bag</span>
              <span class="lv-mini-mode-chip"></span>
            </div>

            <div class="lv-mini-body">
              <div class="lv-mini-hero">
                <div class="lv-mini-copy">
                  <span class="lv-mini-eyebrow"></span>
                  <div class="lv-mini-h1">Lumina Aura One</div>
                  <div class="lv-mini-sub"></div>
                  <div class="lv-mini-cta-row">
                    <span class="lv-mini-cta"></span>
                    <span class="lv-mini-fine" data-lv-fine-print>45-day return · $349</span>
                  </div>
                </div>
                <div class="lv-mini-photo">
                  <img src="/assets/dualmind-adaptive-ui/headphone-aura.jpg" alt="" aria-hidden="true" />
                </div>
              </div>

              <div class="lv-s1-moods" aria-hidden="true">
                <span class="is-active">All</span>
                <span>Warm</span>
                <span>Studio</span>
              </div>

              <div class="lv-s2-workbench" aria-hidden="true">
                <div class="lv-s2-filters">
                  <span>Max $400 ▬▬●─</span>
                  <span>ANC ≥35dB ─●▬▬</span>
                </div>
                <div class="lv-s2-cards">
                  <div class="lv-s2-card">
                    <strong>Aura One</strong>
                    <div class="lv-mbar"><span>ANC</span><i><b style="width:88%"></b></i><em>-42dB</em></div>
                    <div class="lv-mbar"><span>THD</span><i><b style="width:78%;background:#0d9488"></b></i><em>0.18%</em></div>
                  </div>
                  <div class="lv-s2-card">
                    <strong>Studio R4</strong>
                    <div class="lv-mbar"><span>ANC</span><i><b style="width:58%"></b></i><em>-28dB</em></div>
                    <div class="lv-mbar"><span>THD</span><i><b style="width:94%;background:#0d9488"></b></i><em>0.06%</em></div>
                  </div>
                </div>
              </div>
            </div>

            <svg class="lv-cursor" data-lv-cursor viewBox="0 0 18 22" aria-hidden="true">
              <path d="M2 2 L15 11 L9 12.5 L12 19 L9.5 20 L6.5 13.5 L2 17 Z" fill="#0f172a" stroke="#ffffff" stroke-width="1.3" stroke-linejoin="round" />
            </svg>
          </div>
        </div>
        <div class="lv-laptop-base" aria-hidden="true"></div>

        <div class="lv-hmm-strip">
          <div class="lv-hmm-top">
            <span class="lv-node-label">ON-DEVICE MODEL</span>
            <span class="lv-decision" data-lv-decision data-tone="bal">On-device HMM</span>
          </div>
          <div class="lv-hmm-bars">
            <div class="lv-hbar">
              <span>S1</span>
              <div class="lv-htrack"><div class="lv-hfill lv-fill-s1" data-lv-bar="s1"></div><i class="lv-gate"></i></div>
              <em data-lv-val="s1">74%</em>
            </div>
            <div class="lv-hbar">
              <span>Bal</span>
              <div class="lv-htrack"><div class="lv-hfill lv-fill-bal" data-lv-bar="bal"></div></div>
              <em data-lv-val="bal">12%</em>
            </div>
            <div class="lv-hbar">
              <span>S2</span>
              <div class="lv-htrack"><div class="lv-hfill lv-fill-s2" data-lv-bar="s2"></div><i class="lv-gate"></i></div>
              <em data-lv-val="s2">14%</em>
            </div>
          </div>
        </div>
      </div>

      <!-- WIRE: Laptop <-> Gemini Flash Live -->
      <div class="lv-wire-col" aria-hidden="true">
        <div class="lv-wire-lbl" data-lv-wire-top>state</div>
        <svg class="lv-wire-svg" viewBox="0 0 96 46">
          <defs>
            <marker id="lv-arr-r" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M1,1.2 L7,4 L1,6.8" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-linecap="round" />
            </marker>
            <marker id="lv-arr-l" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M1,1.2 L7,4 L1,6.8" fill="none" stroke="#7c3aed" stroke-width="1.4" stroke-linecap="round" />
            </marker>
          </defs>
          <line x1="6" y1="12" x2="88" y2="12" stroke="#cbd5e1" stroke-width="1.3" marker-end="url(#lv-arr-r)" />
          <circle data-lv-req-packet cx="12" cy="12" r="4" fill="#0f4c81" opacity="0" />
          <line x1="90" y1="34" x2="8" y2="34" stroke="#ddd6fe" stroke-width="1.3" stroke-dasharray="4 3" marker-end="url(#lv-arr-l)" />
          <circle data-lv-res-packet cx="84" cy="34" r="4" fill="#7c3aed" opacity="0" />
        </svg>
        <div class="lv-wire-lbl" data-lv-wire-bot>directive</div>
      </div>

      <!-- RIGHT: Gemini Flash Live (ultra-minimal) -->
      <div class="lv-gemini-col" data-lv-gemini-card data-state="live">
        <svg class="lv-gemini-star" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2 C12.8 8.2 15.8 11.2 22 12 C15.8 12.8 12.8 15.8 12 22 C11.2 15.8 8.2 12.8 2 12 C8.2 11.2 11.2 8.2 12 2 Z" fill="currentColor" />
        </svg>
        <div class="lv-gemini-title">Gemini</div>
        <div class="lv-gemini-sub">
          <span class="lv-live-dot" aria-hidden="true"></span>
          <span data-lv-gemini-state>Flash Live</span>
        </div>
      </div>
    </div>

    <div class="dm-min-footer is-centered">
      <div class="dm-min-controls">
        <button type="button" class="dm-min-btn" data-lv-prev>Previous</button>
        <button type="button" class="dm-min-btn" data-lv-toggle aria-pressed="true">Stop</button>
        <button type="button" class="dm-min-btn" data-lv-next>Next</button>
      </div>
    </div>
  `;
}
