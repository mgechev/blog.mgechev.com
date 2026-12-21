/** Clean, mobile-friendly interactive SVG diagrams for the lung screening post. */

const SVG_NS = 'http://www.w3.org/2000/svg';

function sEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
}

function attachButtonKeys(el, onActivate) {
  el.addEventListener('click', onActivate);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onActivate();
    } else if (e.key === ' ') {
      e.preventDefault();
    }
  });
  el.addEventListener('keyup', (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      onActivate();
    }
  });
}

/* ---------- Diagram 1: Signal & Training Pipeline (6 clean stages) ---------- */

const PIPE_NODES = [
  {
    id: 'audio',
    label: 'Breath Audio',
    sub: '4 stethoscopes',
    x: 12,
    y: 18,
    w: 182,
    h: 58,
    tone: '#0284c7',
    bg: '#f0f9ff',
    note: 'Raw breath cycles (1.2-8.0 s) across 4 stethoscopes, from 44.1 kHz AKGC417L down to 4 kHz Litt3200.',
  },
  {
    id: 'zeropad',
    label: 'Soft-tanh + Zero-Pad',
    sub: 'Keep crackles & length',
    x: 229,
    y: 18,
    w: 182,
    h: 58,
    tone: '#0d9488',
    bg: '#f0fdfa',
    isKey: true,
    note: 'Soft tanh(x / 5*RMS) preserves sharp crackle spikes and clean zero-padding keeps true breath duration (+1.3% solo).',
  },
  {
    id: 'cmvn',
    label: 'Active Rec-CMVN',
    sub: 'Strip mic EQ',
    x: 446,
    y: 18,
    w: 182,
    h: 58,
    tone: '#0d9488',
    bg: '#f0fdfa',
    isKey: true,
    note: 'Normalizes each recording strictly over active breath frames so silence never skews EQ removal (+17.3% on Litt3200).',
  },
  {
    id: 'vit',
    label: 'Foundation ViT',
    sub: 'Patch-Mix + LLRD',
    x: 446,
    y: 112,
    w: 182,
    h: 58,
    tone: '#7c3aed',
    bg: '#f5f3ff',
    note: 'AudioSet-2M pretrained encoder (86M-307M params) fine-tuned with token Patch-Mix and layer-wise LR decay.',
  },
  {
    id: 'pool',
    label: 'Physics Pool + GRL',
    sub: 'Crackle / Wheeze',
    x: 229,
    y: 112,
    w: 182,
    h: 58,
    tone: '#0d9488',
    bg: '#f0fdfa',
    isKey: true,
    note: '2D crackle-flux and wheeze-persistence priors guide attention while a Gradient Reversal head erases stethoscope identity.',
  },
  {
    id: 'asam',
    label: 'ASAM + Fold Soup',
    sub: 'Intact-Breath TTA',
    x: 12,
    y: 112,
    w: 182,
    h: 58,
    tone: '#16a34a',
    bg: '#f0fdf4',
    isKey: true,
    note: 'AdaptiveSAM finds flat minima, Top-3 EMA checkpoints are weight-averaged per fold, and TTA shifts breaths without wrapping.',
  },
];

const PIPE_EDGES = [
  ['audio', 'zeropad'],
  ['zeropad', 'cmvn'],
  ['cmvn', 'vit'],
  ['vit', 'pool'],
  ['pool', 'asam'],
];

const PIPE_ORDER = ['audio', 'zeropad', 'cmvn', 'vit', 'pool', 'asam'];

export function mountLungPipelineDiagram(root) {
  let selectedId = 'zeropad';
  let timer = null;
  let stepIdx = -1;

  const map = new Map(PIPE_NODES.map((n) => [n.id, n]));
  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'ls-btn';
  playBtn.textContent = '▶ Trace';

  const header = document.createElement('div');
  header.className = 'ls-hdr';
  const kicker = document.createElement('div');
  kicker.className = 'ls-kicker';
  kicker.textContent = 'Stethoscope-Invariant Pipeline';

  const actions = document.createElement('div');
  actions.className = 'ls-actions';
  const pill = document.createElement('span');
  pill.className = 'ls-pill';
  pill.textContent = 'Dotted = Key Upgrades';
  actions.append(pill, playBtn);
  header.append(kicker, actions);

  const svg = sEl('svg', {
    viewBox: '0 0 640 188',
    class: 'ls-flow-svg',
    role: 'img',
    'aria-label': 'Stethoscope-invariant lung screening pipeline diagram',
  });
  const caption = document.createElement('div');
  caption.className = 'ls-caption';
  caption.setAttribute('aria-live', 'polite');

  root.replaceChildren(header, svg, caption);

  function render() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const defs = sEl('defs');
    const mk = (id, fill) => {
      const m = sEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 8,
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: 'auto-start-reverse',
      });
      m.appendChild(sEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill }));
      return m;
    };
    defs.append(mk('ls-arr', '#94a3b8'), mk('ls-hot', '#0d9488'));
    svg.appendChild(defs);

    for (const [fromId, toId] of PIPE_EDGES) {
      const a = map.get(fromId);
      const b = map.get(toId);
      const hot = fromId === selectedId || toId === selectedId;
      let d;
      if (b.y > a.y) {
        const x = a.x + a.w / 2;
        d = `M ${x} ${a.y + a.h} L ${x} ${b.y - 2}`;
      } else if (b.x > a.x) {
        d = `M ${a.x + a.w} ${a.y + a.h / 2} L ${b.x - 2} ${b.y + b.h / 2}`;
      } else {
        d = `M ${a.x} ${a.y + a.h / 2} L ${b.x + b.w + 2} ${b.y + b.h / 2}`;
      }
      svg.appendChild(
        sEl('path', {
          d,
          fill: 'none',
          stroke: hot ? '#0d9488' : '#cbd5e1',
          'stroke-width': hot ? 2.4 : 1.6,
          'stroke-dasharray': hot ? '5 3' : 'none',
          'marker-end': hot ? 'url(#ls-hot)' : 'url(#ls-arr)',
        }),
      );
    }

    for (const n of PIPE_NODES) {
      const active = n.id === selectedId;
      const g = sEl('g', {
        tabindex: '0',
        role: 'button',
        'aria-label': `${n.label}: ${n.sub}`,
        'aria-pressed': active ? 'true' : 'false',
        class: 'ls-node',
      });
      attachButtonKeys(g, () => {
        selectedId = n.id;
        render();
      });
      const rectAttrs = {
        x: n.x,
        y: n.y,
        width: n.w,
        height: n.h,
        rx: 9,
        fill: active ? n.bg : '#ffffff',
        stroke: active ? n.tone : n.isKey ? n.tone : '#cbd5e1',
        'stroke-width': active ? 2.4 : n.isKey ? 1.6 : 1.2,
      };
      if (n.isKey) rectAttrs['stroke-dasharray'] = '4 3';
      g.append(
        sEl('rect', rectAttrs),
        sEl(
          'text',
          {
            x: n.x + 12,
            y: n.y + 25,
            fill: '#0f172a',
            'font-family': 'Inter, -apple-system, sans-serif',
            'font-size': '13.5',
            'font-weight': '700',
          },
          n.label,
        ),
        sEl(
          'text',
          {
            x: n.x + 12,
            y: n.y + 44,
            fill: active ? n.tone : '#64748b',
            'font-family': 'ui-monospace, Menlo, monospace',
            'font-size': '11',
            'font-weight': '600',
          },
          n.sub,
        ),
      );
      svg.appendChild(g);
    }

    const curr = map.get(selectedId);
    caption.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = `${curr.label}: `;
    caption.append(strong, document.createTextNode(curr.note));
  }

  playBtn.addEventListener('click', () => {
    if (timer) {
      window.clearInterval(timer);
      timer = null;
      playBtn.textContent = '▶ Trace';
      return;
    }
    playBtn.textContent = '⏸ Pause';
    const advance = () => {
      stepIdx = (stepIdx + 1) % PIPE_ORDER.length;
      selectedId = PIPE_ORDER[stepIdx];
      render();
    };
    advance();
    timer = window.setInterval(advance, 1100);
  });

  render();
}

/* ---------- Diagram 2: 5-Family Ensemble (clean 3-column flow) ---------- */

const ENS_NODES = [
  {
    id: 'eat_base',
    label: 'EAT-Base',
    sub: '88M · 57%',
    x: 12,
    y: 12,
    w: 156,
    h: 44,
    tone: '#0d9488',
    bg: '#f0fdfa',
    note: 'Self-distilled AudioSet-2M ViT (48.6% mAP). Best solo model at 66.27% — beats peer-reviewed ADD-RSC alone.',
  },
  {
    id: 'eat_large',
    label: 'EAT-Large',
    sub: '307M · 10%',
    x: 12,
    y: 66,
    w: 156,
    h: 44,
    tone: '#0f766e',
    bg: '#f0fdfa',
    note: '24-layer EAT-Large (49.5% mAP) on Zero-Pad spectrograms. Highest single-model AKGC417L score (66.6%).',
  },
  {
    id: 'clap',
    label: 'CLAP-HTSAT',
    sub: '28-153M · 16%',
    x: 12,
    y: 120,
    w: 156,
    h: 44,
    tone: '#0284c7',
    bg: '#f0f9ff',
    note: 'Hierarchical Swin Transformer pretrained on 630k audio-text pairs. Strong orthogonal contrast on tonal wheezes.',
  },
  {
    id: 'ast',
    label: 'AST-798',
    sub: '86M · 11%',
    x: 12,
    y: 174,
    w: 156,
    h: 44,
    tone: '#7c3aed',
    bg: '#f5f3ff',
    note: 'Overlapping 16x16 stride-10 patches (948 tokens, 2.5x denser grid). Pushed the ensemble past 67% (to 67.18%).',
  },
  {
    id: 'beats',
    label: 'BEATs_iter3+',
    sub: '90M · 6%',
    x: 12,
    y: 228,
    w: 156,
    h: 44,
    tone: '#d97706',
    bg: '#fffbeb',
    note: 'Discrete acoustic-tokenizer DeepNorm ViT (50.6% AudioSet mAP). Delivered the final push from 67.18% to 67.48%.',
  },
  {
    id: 'blend',
    label: 'OOF Z-Score',
    sub: 'Zero-leakage blend',
    x: 230,
    y: 66,
    w: 168,
    h: 58,
    tone: '#0d9488',
    bg: '#f0fdfa',
    note: 'Standardizes each model using only its out-of-fold mean and std before weighting so no single family dominates.',
  },
  {
    id: 'smooth',
    label: 'Rec Smoothing',
    sub: '35% clip mean',
    x: 230,
    y: 160,
    w: 168,
    h: 58,
    tone: '#7c3aed',
    bg: '#f5f3ff',
    note: 'Blends 65% breath logits with 35% recording-mean logits from the same chest spot, lifting Litt3200 by +3.5%.',
  },
  {
    id: 'out',
    label: 'StethoFuse Output',
    sub: '67.48% ICBHI',
    x: 454,
    y: 112,
    w: 174,
    h: 62,
    tone: '#16a34a',
    bg: '#f0fdf4',
    note: 'Applies one nested-OOF threshold shift (d0 = -0.074) to predict Normal, Crackle, Wheeze, or Both (57.82% Macro F1).',
  },
];

const ENS_EDGES = [
  ['eat_base', 'blend'],
  ['eat_large', 'blend'],
  ['clap', 'blend'],
  ['ast', 'blend'],
  ['beats', 'blend'],
  ['blend', 'smooth'],
  ['smooth', 'out'],
];

const ENS_ORDER = ['eat_base', 'eat_large', 'clap', 'ast', 'beats', 'blend', 'smooth', 'out'];

export function mountEnsembleDiagram(root) {
  let selectedId = 'beats';
  let timer = null;
  let stepIdx = -1;

  const map = new Map(ENS_NODES.map((n) => [n.id, n]));
  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'ls-btn';
  playBtn.textContent = '▶ Trace';

  const header = document.createElement('div');
  header.className = 'ls-hdr';
  const kicker = document.createElement('div');
  kicker.className = 'ls-kicker';
  kicker.textContent = 'StethoFuse · 5-Family Composition (67.48% Test)';
  const actions = document.createElement('div');
  actions.className = 'ls-actions';
  actions.append(playBtn);
  header.append(kicker, actions);

  const svg = sEl('svg', {
    viewBox: '0 0 640 284',
    class: 'ls-flow-svg',
    role: 'img',
    'aria-label': '5-family audio-only lung screening ensemble diagram',
  });
  const caption = document.createElement('div');
  caption.className = 'ls-caption';
  caption.setAttribute('aria-live', 'polite');

  root.replaceChildren(header, svg, caption);

  function render() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const defs = sEl('defs');
    const mk = (id, fill) => {
      const m = sEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: 8,
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: 'auto-start-reverse',
      });
      m.appendChild(sEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill }));
      return m;
    };
    defs.append(mk('ls-e-arr', '#94a3b8'), mk('ls-e-hot', '#0d9488'));
    svg.appendChild(defs);

    for (const [fromId, toId] of ENS_EDGES) {
      const a = map.get(fromId);
      const b = map.get(toId);
      const hot = fromId === selectedId || toId === selectedId;
      let d;
      if (fromId === 'blend' && toId === 'smooth') {
        const x = a.x + a.w / 2;
        d = `M ${x} ${a.y + a.h} L ${x} ${b.y - 2}`;
      } else {
        const x1 = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const x2 = b.x - 2;
        const y2 = b.y + b.h / 2;
        const dx = Math.max(18, Math.abs(x2 - x1) * 0.45);
        d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      }
      svg.appendChild(
        sEl('path', {
          d,
          fill: 'none',
          stroke: hot ? '#0d9488' : '#cbd5e1',
          'stroke-width': hot ? 2.4 : 1.5,
          'stroke-dasharray': hot ? '5 3' : 'none',
          'marker-end': hot ? 'url(#ls-e-hot)' : 'url(#ls-e-arr)',
        }),
      );
    }

    for (const n of ENS_NODES) {
      const active = n.id === selectedId;
      const g = sEl('g', {
        tabindex: '0',
        role: 'button',
        'aria-label': `${n.label}: ${n.sub}`,
        'aria-pressed': active ? 'true' : 'false',
        class: 'ls-node',
      });
      attachButtonKeys(g, () => {
        selectedId = n.id;
        render();
      });
      const tall = n.h > 50;
      g.append(
        sEl('rect', {
          x: n.x,
          y: n.y,
          width: n.w,
          height: n.h,
          rx: 9,
          fill: active ? n.bg : '#ffffff',
          stroke: active ? n.tone : '#cbd5e1',
          'stroke-width': active ? 2.4 : 1.3,
        }),
        sEl(
          'text',
          {
            x: n.x + 12,
            y: n.y + (tall ? 25 : 20),
            fill: '#0f172a',
            'font-family': 'Inter, -apple-system, sans-serif',
            'font-size': '13.5',
            'font-weight': '700',
          },
          n.label,
        ),
        sEl(
          'text',
          {
            x: n.x + 12,
            y: n.y + (tall ? 44 : 36),
            fill: active ? n.tone : '#64748b',
            'font-family': 'ui-monospace, Menlo, monospace',
            'font-size': '11',
            'font-weight': '600',
          },
          n.sub,
        ),
      );
      svg.appendChild(g);
    }

    const curr = map.get(selectedId);
    caption.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = `${curr.label}: `;
    caption.append(strong, document.createTextNode(curr.note));
  }

  playBtn.addEventListener('click', () => {
    if (timer) {
      window.clearInterval(timer);
      timer = null;
      playBtn.textContent = '▶ Trace';
      return;
    }
    playBtn.textContent = '⏸ Pause';
    const advance = () => {
      stepIdx = (stepIdx + 1) % ENS_ORDER.length;
      selectedId = ENS_ORDER[stepIdx];
      render();
    };
    advance();
    timer = window.setInterval(advance, 1100);
  });

  render();
}
