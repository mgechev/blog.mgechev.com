/** Compact inline SVG pipeline chart tailored for blog.mgechev.com light theme. */

const SVG_NS = 'http://www.w3.org/2000/svg';

const NODES = [
  { id: 'irig', label: 'iRig Audio', sub: 'Voltage (48 kHz)', x: 16, y: 84, w: 112, h: 54, tone: '#0284c7', bg: '#f0f9ff', note: 'Captures clean electric guitar DI pickup voltage (-1.0 to +1.0) and resamples for both audio streams.' },
  { id: 'hcqt', label: '6-Harmonic CQT', sub: '0.5x..5x @ 50 Hz', x: 158, y: 26, w: 130, h: 54, tone: '#0d9488', bg: '#f0fdfa', note: 'Turns voltage into a 6-channel time-by-fret image so a note and its overtones line up vertically.' },
  { id: 'bp', label: 'Basic Pitch', sub: '225 KB ONNX', x: 158, y: 142, w: 130, h: 54, tone: '#d97706', bg: '#fffbeb', note: 'Pre-trained Spotify CNN that separates true polyphonic notes from string overtones across unseen guitars.' },
  { id: 'resnet', label: '2D ResNet + Fuse', sub: '3x3 CNN -> 192d', x: 318, y: 60, w: 132, h: 54, tone: '#0d9488', bg: '#f0fdfa', note: 'Extracts local pitch and string-thickness timbre features from the 6-Harmonic CQT and fuses Basic Pitch.' },
  { id: 'conformer', label: 'Conformer', sub: 'Attn + 300ms Conv', x: 480, y: 60, w: 126, h: 54, tone: '#7c3aed', bg: '#f5f3ff', note: '4-layer Macaron Conformer: self-attention tracks 2s hand context while 1D conv spots 300 ms pick attacks.' },
  { id: 'heads', label: 'Output Heads', sub: 'Pitch + Frets', x: 636, y: 60, w: 116, h: 54, tone: '#7c3aed', bg: '#f5f3ff', note: 'Translates 192-dim features into 49 pitch probabilities, string onsets/offsets, and per-string fret scores.' },
  { id: 'viterbi', label: 'Blend + Viterbi', sub: '60% BP + Hand Path', x: 480, y: 148, w: 150, h: 54, tone: '#16a34a', bg: '#f0fdf4', note: 'Blends 60% Basic Pitch + 40% model pitch, then scores valid 6-string fingerings by timbre and ergonomics.' },
  { id: 'ui', label: 'Fretboard UI', sub: 'Locked Voicing', x: 660, y: 148, w: 114, h: 54, tone: '#0284c7', bg: '#f0f9ff', note: 'Applies a certainty lock to stop flickering and renders the chord symbol, intervals, and scrolling tab.' },
];

const EDGES = [
  ['irig', 'hcqt'],
  ['irig', 'bp'],
  ['hcqt', 'resnet'],
  ['bp', 'resnet'],
  ['resnet', 'conformer'],
  ['conformer', 'heads'],
  ['bp', 'viterbi'],
  ['heads', 'viterbi'],
  ['viterbi', 'ui'],
];

const ORDER = ['irig', 'hcqt', 'bp', 'resnet', 'conformer', 'heads', 'viterbi', 'ui'];

function sEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
}

export function mountCompactPipelineChart(root) {
  let selectedId = 'conformer';
  let timer = null;
  let stepIdx = -1;

  const map = new Map(NODES.map((n) => [n.id, n]));
  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'gml-btn';
  playBtn.textContent = '▶ Trace Signal';

  const explorerLink = document.createElement('a');
  explorerLink.href = 'https://mgechev.github.io/visualizations/guitar_ml/';
  explorerLink.target = '_blank';
  explorerLink.rel = 'noopener';
  explorerLink.className = 'gml-link-btn';
  explorerLink.textContent = 'Full Explorer ↗';

  const header = document.createElement('div');
  header.className = 'gml-hdr';
  const kicker = document.createElement('div');
  kicker.className = 'gml-kicker';
  kicker.textContent = 'guitar-ml Pipeline';

  const actions = document.createElement('div');
  actions.className = 'gml-actions';
  actions.append(playBtn, explorerLink);
  header.append(kicker, actions);

  const svg = sEl('svg', { viewBox: '0 0 790 222', class: 'gml-flow-svg', role: 'img', 'aria-label': 'guitar-ml compact pipeline chart' });
  const caption = document.createElement('div');
  caption.className = 'gml-caption';

  root.replaceChildren(header, svg, caption);

  function render() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const defs = sEl('defs');
    const mk = (id, fill) => {
      const m = sEl('marker', { id, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 5.5, markerHeight: 5.5, orient: 'auto-start-reverse' });
      m.appendChild(sEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill }));
      return m;
    };
    defs.append(mk('gml-arr', '#94a3b8'), mk('gml-arr-hot', '#0d9488'));
    svg.appendChild(defs);

    for (const [fromId, toId] of EDGES) {
      const a = map.get(fromId), b = map.get(toId);
      const hot = fromId === selectedId || toId === selectedId;
      const down = b.y > a.y + a.h && b.x < a.x + a.w;
      let d;
      if (down) {
        const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w * 0.68, y2 = b.y;
        d = `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
      } else {
        const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
        const dx = Math.max(18, Math.abs(x2 - x1) * 0.45);
        d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      }
      svg.appendChild(sEl('path', {
        d, fill: 'none',
        stroke: hot ? '#0d9488' : '#cbd5e1',
        'stroke-width': hot ? 2.2 : 1.5,
        'stroke-dasharray': hot ? '5 3' : 'none',
        'marker-end': hot ? 'url(#gml-arr-hot)' : 'url(#gml-arr)',
      }));
    }

    for (const n of NODES) {
      const active = n.id === selectedId;
      const g = sEl('g', { tabindex: '0', role: 'button', 'aria-label': `${n.label}: ${n.sub}`, style: 'cursor:pointer' });
      g.addEventListener('click', () => { selectedId = n.id; render(); });
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectedId = n.id; render(); } });
      g.append(
        sEl('rect', {
          x: n.x, y: n.y, width: n.w, height: n.h, rx: 8,
          fill: active ? n.bg : '#ffffff',
          stroke: active ? n.tone : '#cbd5e1',
          'stroke-width': active ? 2.2 : 1.2,
        }),
        sEl('text', {
          x: n.x + 10, y: n.y + 22, fill: '#0f172a',
          'font-family': 'Inter, -apple-system, sans-serif', 'font-size': '12', 'font-weight': '700',
        }, n.label),
        sEl('text', {
          x: n.x + 10, y: n.y + 39, fill: active ? n.tone : '#64748b',
          'font-family': 'ui-monospace, Menlo, monospace', 'font-size': '10', 'font-weight': '600',
        }, n.sub),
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
    timer = window.setInterval(advance, 900);
  });

  render();
}
