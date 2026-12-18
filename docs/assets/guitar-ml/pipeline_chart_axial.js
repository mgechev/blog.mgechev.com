/** Interactive SVG diagram for the 2D Harmonic-Axial + RoPE Conformer + Beam Tracker pipeline. */

const SVG_NS = 'http://www.w3.org/2000/svg';

const NODES = [
  {
    id: 'audio',
    label: 'Guitar Audio',
    sub: 'DI / Mic / Nylon',
    x: 12,
    y: 96,
    w: 108,
    h: 54,
    tone: '#0284c7',
    bg: '#f0f9ff',
    note: 'Captures live audio from an audio interface (DI), steel acoustic, or room-mic nylon guitar and feeds three synchronized acoustic paths.',
  },
  {
    id: 'hcqt',
    label: 'HCQT + Delta',
    sub: '12 ch · 48 frets',
    x: 146,
    y: 16,
    w: 132,
    h: 54,
    tone: '#0d9488',
    bg: '#f0fdfa',
    isNew: true,
    note: 'Stacks 6-Harmonic CQT with its causal frame-to-frame derivative (delta-HCQT) so sharp pluck attacks stand out clearly from decaying sustain tails.',
  },
  {
    id: 'logmel',
    label: '20 ms Log-Mel',
    sub: '64 mel · Attacks',
    x: 146,
    y: 96,
    w: 132,
    h: 54,
    tone: '#0d9488',
    bg: '#f0fdfa',
    isNew: true,
    note: 'Short 20 ms window spectrogram that captures crisp pick and finger transients blurred by low-frequency CQT wavelets.',
  },
  {
    id: 'bp',
    label: 'Basic Pitch',
    sub: '225 KB ONNX',
    x: 146,
    y: 176,
    w: 132,
    h: 54,
    tone: '#d97706',
    bg: '#fffbeb',
    note: 'Pre-trained polyphonic pitch prior aligned semitone-for-semitone onto all 48 guitar frets before axial attention.',
  },
  {
    id: 'axial',
    label: 'Harmonic-Axial',
    sub: '4x Blocks · 4.8s',
    x: 306,
    y: 44,
    w: 142,
    h: 62,
    tone: '#0d9488',
    bg: '#f0fdfa',
    isNew: true,
    note: 'Replaces the old 2D ResNet. Preserves all 48 semitones through a Harmonic-Shift Mixer (-12, -7, +7, +12, +19, +24), 48-fret Frequency Self-Attention, and 4.8 s dilated per-semitone sustain convolutions.',
  },
  {
    id: 'conformer',
    label: 'RoPE Conformer',
    sub: '6L · 200ms Causal',
    x: 476,
    y: 44,
    w: 142,
    h: 62,
    tone: '#7c3aed',
    bg: '#f5f3ff',
    isNew: true,
    note: '6-layer Conformer (d=320) with rotary positional embeddings trained in dual mode (200 ms causal lookahead and full context) over 5-second windows to track left-hand movement.',
  },
  {
    id: 'film',
    label: 'ToneFiLM + Heads',
    sub: 'Pitch + 6x21 Frets',
    x: 644,
    y: 44,
    w: 136,
    h: 62,
    tone: '#7c3aed',
    bg: '#f5f3ff',
    isNew: true,
    note: 'Causal FiLM layer adapts automatically to nylon, steel, clean DI, or mic\'d amp tone. Factorized heads predict 49 pitches, string onsets/offsets, and pitch-routed fret logits.',
  },
  {
    id: 'beam',
    label: 'Beam Tracker',
    sub: 'Ergonomic + Hold',
    x: 476,
    y: 152,
    w: 142,
    h: 58,
    tone: '#16a34a',
    bg: '#f0fdf4',
    isNew: true,
    note: 'Stateful fixed-lag beam search fusing 49-pitch log-odds, ergonomic chord span, and same-fret hold hysteresis so notes stop flashing between strings mid-sustain.',
  },
  {
    id: 'ui',
    label: 'Live Fretboard',
    sub: '15-45 ms GPU',
    x: 644,
    y: 152,
    w: 136,
    h: 58,
    tone: '#0284c7',
    bg: '#f0f9ff',
    note: 'Renders stable chord symbols, intervals, and scrolling tablature in real time (14.7 ms solo or 44.8 ms 3-model ensemble on Apple Silicon MPS, or 45 ms CPU in browser ONNX).',
  },
];

const EDGES = [
  ['audio', 'hcqt'],
  ['audio', 'logmel'],
  ['audio', 'bp'],
  ['hcqt', 'axial'],
  ['bp', 'axial'],
  ['axial', 'conformer'],
  ['logmel', 'conformer'],
  ['bp', 'conformer'],
  ['conformer', 'film'],
  ['film', 'beam'],
  ['beam', 'ui'],
];

const ORDER = ['audio', 'hcqt', 'logmel', 'bp', 'axial', 'conformer', 'film', 'beam', 'ui'];

function sEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
}

export function mountAxialPipelineChart(root) {
  let selectedId = 'axial';
  let timer = null;
  let stepIdx = -1;

  const map = new Map(NODES.map((n) => [n.id, n]));
  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'gml-btn';
  playBtn.textContent = '▶ Trace Signal';

  const header = document.createElement('div');
  header.className = 'gml-hdr';
  const kicker = document.createElement('div');
  kicker.className = 'gml-kicker';
  kicker.textContent = '2D Harmonic-Axial + RoPE Conformer Pipeline';

  const actions = document.createElement('div');
  actions.className = 'gml-actions';
  const legendPill = document.createElement('span');
  legendPill.className = 'gml-pill';
  legendPill.textContent = 'Dotted = New / Upgraded';
  actions.append(legendPill, playBtn);
  header.append(kicker, actions);

  const svg = sEl('svg', {
    viewBox: '0 0 792 246',
    class: 'gml-flow-svg',
    role: 'img',
    'aria-label': '2D Harmonic-Axial guitar-ml pipeline diagram',
  });
  const caption = document.createElement('div');
  caption.className = 'gml-caption';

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
        markerWidth: 5.5,
        markerHeight: 5.5,
        orient: 'auto-start-reverse',
      });
      m.appendChild(sEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill }));
      return m;
    };
    defs.append(mk('gml-ax-arr', '#94a3b8'), mk('gml-ax-hot', '#0d9488'));
    svg.appendChild(defs);

    for (const [fromId, toId] of EDGES) {
      const a = map.get(fromId);
      const b = map.get(toId);
      const hot = fromId === selectedId || toId === selectedId;
      const down = b.y > a.y + a.h && b.x < a.x + a.w;
      let d;
      if (down) {
        const x1 = a.x + a.w / 2;
        const y1 = a.y + a.h;
        const x2 = b.x + b.w * 0.72;
        const y2 = b.y;
        d = `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
      } else {
        const x1 = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const x2 = b.x;
        const y2 = b.y + b.h / 2;
        const dx = Math.max(16, Math.abs(x2 - x1) * 0.42);
        d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      }
      svg.appendChild(
        sEl('path', {
          d,
          fill: 'none',
          stroke: hot ? '#0d9488' : '#cbd5e1',
          'stroke-width': hot ? 2.2 : 1.5,
          'stroke-dasharray': hot ? '5 3' : 'none',
          'marker-end': hot ? 'url(#gml-ax-hot)' : 'url(#gml-ax-arr)',
        }),
      );
    }

    for (const n of NODES) {
      const active = n.id === selectedId;
      const g = sEl('g', {
        tabindex: '0',
        role: 'button',
        'aria-label': `${n.label}: ${n.sub}`,
        style: 'cursor:pointer',
      });
      g.addEventListener('click', () => {
        selectedId = n.id;
        render();
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectedId = n.id;
          render();
        }
      });
      const rectAttrs = {
        x: n.x,
        y: n.y,
        width: n.w,
        height: n.h,
        rx: 8,
        fill: active ? n.bg : '#ffffff',
        stroke: active ? n.tone : n.isNew ? n.tone : '#cbd5e1',
        'stroke-width': active ? 2.4 : n.isNew ? 1.6 : 1.2,
      };
      if (n.isNew) rectAttrs['stroke-dasharray'] = '4 3';
      g.append(
        sEl('rect', rectAttrs),
        sEl(
          'text',
          {
            x: n.x + 10,
            y: n.y + 23,
            fill: '#0f172a',
            'font-family': 'Inter, -apple-system, sans-serif',
            'font-size': '12',
            'font-weight': '700',
          },
          n.label,
        ),
        sEl(
          'text',
          {
            x: n.x + 10,
            y: n.y + 41,
            fill: active ? n.tone : '#64748b',
            'font-family': 'ui-monospace, Menlo, monospace',
            'font-size': '10',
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
      playBtn.textContent = '▶ Trace Signal';
      return;
    }
    playBtn.textContent = '⏸ Pause';
    const advance = () => {
      stepIdx = (stepIdx + 1) % ORDER.length;
      selectedId = ORDER[stepIdx];
      render();
    };
    advance();
    timer = window.setInterval(advance, 950);
  });

  render();
}
