/**
 * Minimalist, frameless SVG diagram of the DualMind 4-layer cognitive model.
 * Single Start/Stop button cycles through behavioral states; click any stage to inspect.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

function bindActivate(node, handler) {
  node.addEventListener('click', handler);
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handler();
    } else if (e.key === ' ') {
      e.preventDefault();
    }
  });
  node.addEventListener('keyup', (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      handler();
    }
  });
}

const STAGES = [
  { id: 'sensors', title: 'Browser Signals', sub: 'On-device', x: 14, y: 20, w: 146, h: 158, note: 'Scroll rhythm, text highlights, A↔B revisits, and opt-in webcam deltas stay inside the browser.' },
  { id: 'llr', title: 'Log-EWMA + LLR', sub: 'Debiased', x: 194, y: 46, w: 142, h: 106, note: 'Normalizes against a personal baseline; unobserved modalities stay neutral [0, 0, 0].' },
  { id: 'hmm', title: 'Bayesian HMM', sub: '3 states', x: 370, y: 20, w: 168, h: 158, note: 'Preserves belief during quiet reading, relaxes to Balanced when idle, keeps friction separate.' },
  { id: 'policy', title: 'Flash Live', sub: 'Pre-warmed UI', x: 572, y: 46, w: 134, h: 106, note: 'Hysteresis gates switches; Gemini Flash Live pre-generates the next view for route boundaries.' },
];

const STATES = [
  { belief: [0.84, 0.11, 0.05], friction: 0.1, activeSensors: [0], caption: 'Fast skim - posterior concentrates on System 1 (84%).' },
  { belief: [0.06, 0.12, 0.82], friction: 0.16, activeSensors: [1, 2, 3], caption: 'Deep compare - highlights & A↔B revisits lift System 2 (82%).' },
  { belief: [0.22, 0.52, 0.26], friction: 0.72, activeSensors: [0, 1], caption: 'UX friction (72%) - simplifies copy without forcing System 2.' },
  { belief: [0.24, 0.52, 0.24], friction: 0.08, activeSensors: [], caption: 'Idle (>20s) - diffuses gently back to Balanced.' },
];

export function mountDualMindModelDiagram(root) {
  let stateIdx = 1;
  let selectedStage = 'hmm';
  let customNote = STATES[stateIdx].caption;
  let timer = null;

  const svg = el('svg', {
    viewBox: '0 0 720 232',
    class: 'dm-svg',
    role: 'img',
    'aria-label': 'DualMind 4-layer cognitive model diagram',
  });

  const footer = document.createElement('div');
  footer.className = 'dm-min-footer';

  const controls = document.createElement('div');
  controls.className = 'dm-min-controls';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'dm-min-btn';
  prevBtn.textContent = 'Previous';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'dm-min-btn';
  toggleBtn.textContent = 'Start';
  toggleBtn.setAttribute('aria-pressed', 'false');

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'dm-min-btn';
  nextBtn.textContent = 'Next';

  controls.append(prevBtn, toggleBtn, nextBtn);

  const caption = document.createElement('p');
  caption.className = 'dm-min-caption';
  caption.setAttribute('aria-live', 'polite');

  footer.append(caption, controls);
  root.replaceChildren(svg, footer);

  function stop() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    toggleBtn.textContent = 'Start';
    toggleBtn.setAttribute('aria-pressed', 'false');
  }

  prevBtn.addEventListener('click', () => {
    stop();
    stateIdx = (stateIdx - 1 + STATES.length) % STATES.length;
    customNote = STATES[stateIdx].caption;
    render();
  });

  nextBtn.addEventListener('click', () => {
    stop();
    stateIdx = (stateIdx + 1) % STATES.length;
    customNote = STATES[stateIdx].caption;
    render();
  });

  toggleBtn.addEventListener('click', () => {
    if (timer !== null) {
      stop();
      return;
    }
    toggleBtn.textContent = 'Stop';
    toggleBtn.setAttribute('aria-pressed', 'true');
    stateIdx = (stateIdx + 1) % STATES.length;
    customNote = STATES[stateIdx].caption;
    render();
    timer = setInterval(() => {
      stateIdx = (stateIdx + 1) % STATES.length;
      customNote = STATES[stateIdx].caption;
      render();
    }, 3400);
  });

  function pct(v) {
    return `${Math.round(v * 100)}%`;
  }

  function render() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const { belief, friction, activeSensors } = STATES[stateIdx];
    const mode =
      belief[2] >= 0.62
        ? { label: 'System 2', color: '#0f4c81', bg: '#eff6ff' }
        : belief[0] >= 0.62
          ? { label: 'System 1', color: '#b45309', bg: '#fffbeb' }
          : { label: 'Balanced', color: '#475569', bg: '#f8fafc' };

    const defs = el('defs');
    const marker = el('marker', { id: 'dm-arr', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '5', markerHeight: '5', orient: 'auto' });
    marker.append(el('path', { d: 'M1,1.2 L7,4 L1,6.8', fill: 'none', stroke: '#cbd5e1', 'stroke-width': '1.4', 'stroke-linecap': 'round' }));
    defs.append(marker);
    svg.append(defs);

    for (const d of ['M 160 100 L 192 100', 'M 336 100 L 368 100', 'M 538 100 L 570 100']) {
      svg.append(el('path', { d, fill: 'none', stroke: '#cbd5e1', 'stroke-width': '1.4', 'marker-end': 'url(#dm-arr)' }));
    }

    for (const st of STAGES) {
      const isSelected = selectedStage === st.id;
      const g = el('g', { class: 'dm-node', tabindex: '0', role: 'button', 'aria-label': st.title });
      g.append(el('rect', {
        x: st.x,
        y: st.y,
        width: st.w,
        height: st.h,
        rx: '10',
        fill: isSelected ? '#f8fafc' : '#ffffff',
        stroke: isSelected ? mode.color : '#e2e8f0',
        'stroke-width': isSelected ? '1.4' : '1',
      }));
      g.append(el('text', { x: st.x + 12, y: st.y + 20, fill: '#0f172a', 'font-size': '11', 'font-weight': '700' }, st.title));
      g.append(el('text', { x: st.x + 12, y: st.y + 33, fill: '#94a3b8', 'font-size': '9' }, st.sub));
      bindActivate(g, () => {
        stop();
        selectedStage = st.id;
        customNote = st.note;
        render();
      });
      svg.append(g);
    }

    ['Pointer · Scroll', 'Select · Zoom', 'A ↔ B Nav', 'Opt-in Cam'].forEach((lbl, idx) => {
      const sy = 68 + idx * 25;
      const active = activeSensors.includes(idx);
      svg.append(el('circle', { cx: 30, cy: sy + 9, r: '3', fill: active ? mode.color : '#cbd5e1' }));
      svg.append(el('text', { x: 40, y: sy + 12.5, fill: active ? '#0f172a' : '#94a3b8', 'font-size': '9.5', 'font-weight': active ? '600' : '400' }, lbl));
    });

    [
      { label: 'S1', val: belief[0], color: '#b45309' },
      { label: 'Bal', val: belief[1], color: '#94a3b8' },
      { label: 'S2', val: belief[2], color: '#0f4c81' },
    ].forEach((item, idx) => {
      const by = 96 + idx * 17;
      svg.append(el('text', { x: 206, y: by + 7, fill: '#94a3b8', 'font-size': '9', 'font-family': 'ui-monospace,monospace' }, item.label));
      svg.append(el('rect', { x: 230, y: by + 1, width: 92, height: 6, rx: '3', fill: '#f1f5f9' }));
      svg.append(el('rect', { x: 230, y: by + 1, width: Math.max(6, Math.round(item.val * 92)), height: 6, rx: '3', fill: item.color }));
    });

    const nodes = [
      { label: 'S1', p: belief[0], cx: 408, cy: 132, color: '#b45309' },
      { label: 'Bal', p: belief[1], cx: 454, cy: 82, color: '#64748b' },
      { label: 'S2', p: belief[2], cx: 500, cy: 132, color: '#0f4c81' },
    ];
    for (const [a, b] of [[nodes[0], nodes[1]], [nodes[1], nodes[2]], [nodes[0], nodes[2]]]) {
      svg.append(el('line', { x1: a.cx, y1: a.cy, x2: b.cx, y2: b.cy, stroke: '#e2e8f0', 'stroke-width': '1', 'stroke-dasharray': '2 3' }));
    }
    for (const n of nodes) {
      const r = 11 + n.p * 13;
      svg.append(el('circle', { cx: n.cx, cy: n.cy, r: r.toFixed(1), fill: n.color, 'fill-opacity': (0.12 + n.p * 0.22).toFixed(2), stroke: n.color, 'stroke-width': n.p > 0.5 ? '1.8' : '1' }));
      svg.append(el('text', { x: n.cx, y: n.cy - 1, 'text-anchor': 'middle', fill: '#0f172a', 'font-size': '9', 'font-weight': '700' }, n.label));
      svg.append(el('text', { x: n.cx, y: n.cy + 9, 'text-anchor': 'middle', fill: n.color, 'font-size': '8.5', 'font-family': 'ui-monospace,monospace', 'font-weight': '700' }, pct(n.p)));
    }

    svg.append(el('rect', { x: 586, y: 94, width: 106, height: 26, rx: '13', fill: mode.bg }));
    svg.append(el('text', { x: 639, y: 111, 'text-anchor': 'middle', fill: mode.color, 'font-size': '10.5', 'font-weight': '700' }, mode.label));

    // Minimal orthogonal friction line
    const fHigh = friction >= 0.55;
    svg.append(el('text', { x: 14, y: 210, fill: '#64748b', 'font-size': '9.5', 'font-weight': '600' }, 'Orthogonal Friction'));
    svg.append(el('rect', { x: 132, y: 203, width: 420, height: 6, rx: '3', fill: '#f1f5f9' }));
    svg.append(el('rect', { x: 132, y: 203, width: Math.round(friction * 420), height: 6, rx: '3', fill: fHigh ? '#ea580c' : '#94a3b8' }));
    svg.append(el('text', { x: 564, y: 210, fill: fHigh ? '#c2410c' : '#64748b', 'font-size': '9.5', 'font-family': 'ui-monospace,monospace', 'font-weight': '700' }, `${pct(friction)}${fHigh ? ' → Simplify copy' : ''}`));

    caption.textContent = customNote;
  }

  render();
}
