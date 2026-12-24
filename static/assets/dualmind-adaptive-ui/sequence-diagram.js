/**
 * Minimalist, frameless interactive UML sequence diagram showing how DualMind
 * works in practice: on-device HMM + next-route prediction pre-warming Gemini
 * Flash Live so the adapted UI renders instantaneously on navigation.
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

const ACTORS = [
  { id: 'user', label: 'User / DOM', x: 74, tone: '#475569' },
  { id: 'sensors', label: 'Sensors', x: 214, tone: '#b45309' },
  { id: 'engine', label: 'HMM Engine', x: 356, tone: '#0f4c81' },
  { id: 'ui', label: 'UI Stage', x: 498, tone: '#0d9488' },
  { id: 'flash', label: 'Flash Live', x: 642, tone: '#7c3aed' },
];

const STEPS = [
  { id: 1, from: 0, to: 1, dashed: false, label: '1. Scroll, highlight, A↔B', note: 'Passive listeners observe interaction locally - zero raw events leave the tab.' },
  { id: 2, from: 1, to: 2, dashed: false, label: '2. Clamped LLR window', note: 'Normalized log-likelihood ratios update the model in under 1 ms.' },
  { id: 3, from: 2, to: 2, dashed: false, label: '3. HMM update → P(S2) ≥ 0.65', note: 'Cognitive state crosses hysteresis while the current page stays still.' },
  { id: 4, from: 2, to: 2, dashed: false, label: '4. Predict next route', note: 'A Markov transition model predicts the most likely next page the user will open.' },
  { id: 5, from: 2, to: 4, dashed: false, label: '5. Pre-warm({ mode, nextRoute })', note: 'Only compact cognitive state + predicted route cross to Gemini Flash Live.' },
  { id: 6, from: 4, to: 2, dashed: true, label: '6. Cached UI directive (~220 ms)', note: 'Gemini Flash Live returns structured framing and layout tokens ahead of time.' },
  { id: 7, from: 0, to: 3, dashed: false, label: '7. Navigate to next page', note: 'User clicks into the next view - no popup or interruption mid-read.' },
  { id: 8, from: 2, to: 3, dashed: false, label: '8. Render cached UI', note: 'UI Stage applies the pre-warmed directive immediately in one View Transition.' },
];

export function mountSequenceDiagram(root) {
  let activeIdx = 4;
  let timer = null;

  const svg = el('svg', {
    viewBox: '0 0 720 422',
    class: 'dm-svg',
    role: 'img',
    'aria-label': 'UML sequence diagram of predictive pre-warming with Gemini Flash Live',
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
    activeIdx = (activeIdx - 1 + STEPS.length) % STEPS.length;
    render();
  });

  nextBtn.addEventListener('click', () => {
    stop();
    activeIdx = (activeIdx + 1) % STEPS.length;
    render();
  });

  toggleBtn.addEventListener('click', () => {
    if (timer !== null) {
      stop();
      return;
    }
    toggleBtn.textContent = 'Stop';
    toggleBtn.setAttribute('aria-pressed', 'true');
    activeIdx = 0;
    render();
    timer = setInterval(() => {
      activeIdx = (activeIdx + 1) % STEPS.length;
      render();
    }, 2400);
  });

  function render() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const active = STEPS[activeIdx];
    const defs = el('defs');

    for (const [id, color] of [
      ['seq-arr-muted', '#cbd5e1'],
      ['seq-arr-active', '#0f4c81'],
      ['seq-arr-flash', '#7c3aed'],
    ]) {
      const m = el('marker', { id, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '5.5', markerHeight: '5.5', orient: 'auto' });
      m.append(el('path', { d: 'M1,1.2 L7,4 L1,6.8', fill: 'none', stroke: color, 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      defs.append(m);
    }
    svg.append(defs);

    svg.append(el('line', { x1: 572, y1: 12, x2: 572, y2: 412, stroke: '#e9d5ff', 'stroke-dasharray': '4 4', 'stroke-width': '1.2' }));
    svg.append(el('text', { x: 286, y: 18, 'text-anchor': 'middle', fill: '#94a3b8', 'font-size': '8.5', 'font-family': 'ui-monospace,monospace', 'font-weight': '700' }, 'ON-DEVICE'));
    svg.append(el('text', { x: 642, y: 18, 'text-anchor': 'middle', fill: '#8b5cf6', 'font-size': '8.5', 'font-family': 'ui-monospace,monospace', 'font-weight': '700' }, 'CLOUD'));

    ACTORS.forEach((actor, idx) => {
      const involved = idx === active.from || idx === active.to;
      svg.append(el('line', {
        x1: actor.x,
        y1: 56,
        x2: actor.x,
        y2: 410,
        stroke: involved ? actor.tone : '#e2e8f0',
        'stroke-width': involved ? '1.2' : '1',
        'stroke-dasharray': '3 4',
      }));
      svg.append(el('text', {
        x: actor.x,
        y: 44,
        'text-anchor': 'middle',
        fill: involved ? actor.tone : '#334155',
        'font-size': '11',
        'font-weight': '700',
      }, actor.label));
    });

    STEPS.forEach((step, idx) => {
      const y = 88 + idx * 41;
      const isActive = idx === activeIdx;
      const isFlash = step.from === 4 || step.to === 4;
      const stroke = isActive ? (isFlash ? '#7c3aed' : '#0f4c81') : '#cbd5e1';
      const markerId = isActive ? (isFlash ? 'seq-arr-flash' : 'seq-arr-active') : 'seq-arr-muted';

      const g = el('g', { class: 'dm-node', tabindex: '0', role: 'button', 'aria-label': step.label });
      // Transparent hit area only - never draws an opaque band over the lifelines
      g.append(el('rect', { x: 16, y: y - 18, width: 688, height: 34, fill: 'transparent' }));

      const x1 = ACTORS[step.from].x;
      const x2 = ACTORS[step.to].x;

      if (step.from === step.to) {
        const loopX = x1 + 3;
        g.append(el('path', {
          d: `M ${loopX} ${y - 4} L ${loopX + 32} ${y - 4} L ${loopX + 32} ${y + 10} L ${loopX + 2} ${y + 10}`,
          fill: 'none',
          stroke,
          'stroke-width': isActive ? '2' : '1.1',
          'marker-end': `url(#${markerId})`,
        }));
        g.append(el('text', {
          x: loopX + 40,
          y: y + 6,
          fill: isActive ? '#0f172a' : '#64748b',
          'font-size': '10',
          'font-weight': isActive ? '700' : '500',
          style: 'paint-order:stroke;stroke:#ffffff;stroke-width:4px;stroke-linejoin:round',
        }, step.label));
      } else {
        const dir = x2 > x1 ? 1 : -1;
        const startX = x1 + dir * 4;
        const endX = x2 - dir * 6;
        g.append(el('path', {
          d: `M ${startX} ${y + 6} L ${endX} ${y + 6}`,
          fill: 'none',
          stroke,
          'stroke-width': isActive ? '2' : '1.1',
          'stroke-dasharray': step.dashed ? '5 4' : 'none',
          'marker-end': `url(#${markerId})`,
        }));
        const midX = (startX + endX) / 2;
        g.append(el('text', {
          x: midX,
          y: y - 5,
          'text-anchor': 'middle',
          fill: isActive ? '#0f172a' : '#64748b',
          'font-size': '10',
          'font-weight': isActive ? '700' : '500',
          style: 'paint-order:stroke;stroke:#ffffff;stroke-width:4px;stroke-linejoin:round',
        }, step.label));
      }

      bindActivate(g, () => {
        stop();
        activeIdx = idx;
        render();
      });
      svg.append(g);
    });

    caption.textContent = `${active.id}/8 - ${active.note}`;
  }

  render();
}
