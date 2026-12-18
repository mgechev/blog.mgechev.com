/** Pure JS Stage-1 pitch blend, Stage-2 Viterbi fretboard tracker, certainty lock, and chord namer. */

export const OPEN_MIDI = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4
export const GUITAR_MIN_MIDI = 40;
export const NUM_PITCHES = 49;
export const MAX_FRET = 19;
export const SILENT = 20;

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const CHORD_TEMPLATES = [
  { name: '', intervals: [0, 4, 7] },
  { name: 'm', intervals: [0, 3, 7] },
  { name: '5', intervals: [0, 7] },
  { name: '7', intervals: [0, 4, 7, 10] },
  { name: 'maj7', intervals: [0, 4, 7, 11] },
  { name: 'm7', intervals: [0, 3, 7, 10] },
  { name: 'sus2', intervals: [0, 2, 7] },
  { name: 'sus4', intervals: [0, 5, 7] },
  { name: 'dim', intervals: [0, 3, 6] },
  { name: 'add9', intervals: [0, 2, 4, 7] },
];

export function midiToName(midi) {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function sigmoid(x) {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
}

function softmax21(logits, offset) {
  let maxV = -Infinity;
  for (let i = 0; i < 21; i++) if (logits[offset + i] > maxV) maxV = logits[offset + i];
  const out = new Float32Array(21);
  let sum = 0;
  for (let i = 0; i < 21; i++) {
    out[i] = Math.exp(logits[offset + i] - maxV);
    sum += out[i];
  }
  for (let i = 0; i < 21; i++) out[i] /= sum;
  return out;
}

/** Enumerate physically playable (string, fret) options for a single MIDI pitch. */
function pitchCandidates(midi) {
  const opts = [];
  for (let s = 0; s < 6; s++) {
    const f = midi - OPEN_MIDI[s];
    if (f >= 0 && f <= MAX_FRET) opts.push([s, f]);
  }
  return opts;
}

/** Enumerate top physically playable 6-string fingerings for a set of active MIDI pitches. */
function enumerateVoicings(pitches, frameLogits, tOffset, handCenter) {
  const active = pitches.slice(0, 6);
  if (!active.length) return [[-1, -1, -1, -1, -1, -1]];

  const candLists = active.map((p) => {
    const opts = pitchCandidates(p).map(([s, f]) => {
      const base = tOffset + s * 21;
      const timbre = frameLogits[base + f] - frameLogits[base + SILENT];
      return { s, f, timbre };
    });
    opts.sort((a, b) => b.timbre - a.timbre);
    return opts.slice(0, 3);
  });

  const results = [];
  const usedStrings = new Uint8Array(6);
  const current = [-1, -1, -1, -1, -1, -1];

  function dfs(idx, minF, maxF, scoreSum) {
    if (results.length >= 24) return;
    if (idx === candLists.length) {
      results.push({ frets: current.slice(), score: scoreSum });
      return;
    }
    for (const c of candLists[idx]) {
      if (usedStrings[c.s]) continue;
      const nMin = c.f > 0 ? Math.min(minF, c.f) : minF;
      const nMax = c.f > 0 ? Math.max(maxF, c.f) : maxF;
      if (nMin <= MAX_FRET && nMax - nMin > 5) continue;
      usedStrings[c.s] = 1;
      current[c.s] = c.f;
      const centerPen = c.f > 0 && handCenter != null ? Math.abs(c.f - handCenter) * 0.12 : 0;
      dfs(idx + 1, nMin, nMax, scoreSum + c.timbre - centerPen);
      usedStrings[c.s] = 0;
      current[c.s] = -1;
    }
  }

  dfs(0, 99, 0, 0);
  if (!results.length) {
    // Fallback: greedy per-pitch best unused string
    const fallback = [-1, -1, -1, -1, -1, -1];
    const used = new Uint8Array(6);
    for (const list of candLists) {
      const pick = list.find((c) => !used[c.s]);
      if (pick) { used[pick.s] = 1; fallback[pick.s] = pick.f; }
    }
    return [fallback];
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 8).map((r) => r.frets);
}

function transitionCost(prev, curr) {
  let prevSum = 0, prevN = 0, currSum = 0, currN = 0, retained = 0;
  let minF = 99, maxF = 0;
  for (let s = 0; s < 6; s++) {
    if (prev && prev[s] > 0) { prevSum += prev[s]; prevN++; }
    if (curr[s] > 0) {
      currSum += curr[s]; currN++;
      if (curr[s] < minF) minF = curr[s];
      if (curr[s] > maxF) maxF = curr[s];
    }
    if (prev && prev[s] >= 0 && prev[s] === curr[s]) retained++;
  }
  const shift = prevN && currN ? Math.abs(currSum / currN - prevSum / prevN) : 0;
  const span = currN >= 2 ? Math.max(0, maxF - minF - 3) : 0;
  return 0.45 * retained - 0.35 * shift - 0.40 * span;
}

/** Decode a 100-frame ONNX output batch using pitch-fused Stage-1 + ergonomic Viterbi beam. */
export function decodeV4Window(
  bpFeatures,
  frameLogits,
  pitchLogits,
  onsetLogits,
  numFrames = 100,
  prevState = null,
  offsetLogits = null,
) {
  const frames = [];
  let prevFrets = prevState?.frets ?? [-1, -1, -1, -1, -1, -1];
  let handCenter = prevState?.handCenter ?? null;

  for (let t = 0; t < numFrames; t++) {
    const bpOff = t * 98;
    const pOff = t * NUM_PITCHES;
    const fOff = t * 6 * 21;

    // Stage 1: 85% v9 Harmonic-Axial 49-pitch + 15% Basic Pitch
    const active = [];
    for (let p = 0; p < NUM_PITCHES; p++) {
      const bpProb = bpFeatures[bpOff + p];
      const modelProb = sigmoid(pitchLogits[pOff + p]);
      const blend = 0.15 * bpProb + 0.85 * modelProb;
      if (blend >= 0.42) active.push({ midi: GUITAR_MIN_MIDI + p, prob: blend });
    }
    active.sort((a, b) => b.prob - a.prob);
    const topPitches = active.slice(0, 6).map((a) => a.midi);

    // Stage 2: Score physically valid fingerings with acoustic timbre + pitch agreement + hand continuity
    const candidates = enumerateVoicings(topPitches, frameLogits, fOff, handCenter);
    let bestFrets = candidates[0];
    let bestScore = -Infinity;
    for (const cand of candidates) {
      let score = transitionCost(prevFrets, cand);
      for (let s = 0; s < 6; s++) {
        if (cand[s] >= 0) {
          const base = fOff + s * 21;
          const pIdx = OPEN_MIDI[s] + cand[s] - GUITAR_MIN_MIDI;
          const pBonus = pIdx >= 0 && pIdx < NUM_PITCHES ? 0.30 * pitchLogits[pOff + pIdx] : 0;
          const onP = sigmoid(onsetLogits[t * 6 + s]);
          const offP = offsetLogits ? sigmoid(offsetLogits[t * 6 + s]) : 0;
          const offPen = offP >= 0.70 && onP < 0.42 ? 1.5 * offP : 0;
          score += 1.25 * (frameLogits[base + cand[s]] - frameLogits[base + SILENT]) + pBonus - offPen;
        }
      }
      if (score > bestScore) { bestScore = score; bestFrets = cand; }
    }

    // Compute per-string confidence (blending Stage-1 pitch certainty & softmax)
    const confs = [0, 0, 0, 0, 0, 0];
    const fretted = [];
    for (let s = 0; s < 6; s++) {
      const f = bestFrets[s];
      if (f >= 0) {
        const probs = softmax21(frameLogits, fOff + s * 21);
        const pIdx = OPEN_MIDI[s] + f - GUITAR_MIN_MIDI;
        const s1 = pIdx >= 0 && pIdx < NUM_PITCHES
          ? 0.15 * bpFeatures[bpOff + pIdx] + 0.85 * sigmoid(pitchLogits[pOff + pIdx])
          : probs[f];
        confs[s] = Math.max(probs[f], s1);
        if (f > 0) fretted.push(f);
      }
    }

    if (fretted.length) {
      const avg = fretted.reduce((a, b) => a + b, 0) / fretted.length;
      handCenter = handCenter == null ? avg : 0.72 * handCenter + 0.28 * avg;
    }

    const onsets = [];
    for (let s = 0; s < 6; s++) onsets.push(sigmoid(onsetLogits[t * 6 + s]));

    prevFrets = bestFrets;
    frames.push({ frets: bestFrets, confs, onsets, handCenter });
  }

  return stabilizeFrames(frames);
}

/** Schmitt-trigger display stabilizer (enter >= 0.52, hold >= 0.28, pitch dedup). */
function stabilizeFrames(rawFrames) {
  const locked = [-1, -1, -1, -1, -1, -1];
  return rawFrames.map((fr) => {
    const outFrets = [-1, -1, -1, -1, -1, -1];
    const outConfs = [0, 0, 0, 0, 0, 0];
    const seenMidi = new Map();

    for (let s = 0; s < 6; s++) {
      const f = fr.frets[s];
      const c = fr.confs[s];
      const hasOnset = fr.onsets[s] >= 0.42;
      if (locked[s] === -1) {
        if (f >= 0 && c >= 0.52) locked[s] = f;
      } else if (f === locked[s]) {
        if (c < 0.26) locked[s] = -1;
      } else if (f === -1) {
        if (c < 0.26) locked[s] = -1;
      } else if (c >= 0.76 || (hasOnset && c >= 0.52)) {
        locked[s] = f;
      }

      if (locked[s] >= 0) {
        const midi = OPEN_MIDI[s] + locked[s];
        const prev = seenMidi.get(midi);
        const effConf = f === locked[s] ? c : 0.62;
        if (!prev || effConf > prev.c) {
          if (prev) { outFrets[prev.s] = -1; outConfs[prev.s] = 0; }
          seenMidi.set(midi, { s, c: effConf });
          outFrets[s] = locked[s];
          outConfs[s] = effConf;
        }
      }
    }

    const chord = identifyChord(outFrets);
    const activeConfs = outConfs.filter((x) => x > 0);
    const certainty = activeConfs.length
      ? activeConfs.reduce((a, b) => a + b, 0) / activeConfs.length
      : 0;

    return {
      frets: outFrets,
      confs: outConfs,
      chord: chord.symbol,
      quality: chord.quality,
      notes: chord.notes,
      intervals: chord.intervals,
      certainty,
      handCenter: fr.handCenter,
    };
  });
}

/** Identify chord symbol & per-string interval labels from 6-string fret positions. */
export function identifyChord(frets) {
  const midis = [];
  for (let s = 0; s < 6; s++) if (frets[s] >= 0) midis.push(OPEN_MIDI[s] + frets[s]);
  if (!midis.length) return { symbol: '-', quality: 'Listening...', notes: [], intervals: Array(6).fill(null) };

  const uniqueNotes = [...new Set(midis.map((m) => midiToName(m)))];
  const pcs = [...new Set(midis.map((m) => m % 12))];
  const bassPc = Math.min(...midis) % 12;

  if (pcs.length === 1) {
    const root = NOTE_NAMES[pcs[0]];
    const ivs = frets.map((f) => (f >= 0 ? 'R' : null));
    return { symbol: root, quality: 'Single note', notes: uniqueNotes, intervals: ivs };
  }

  let best = { score: -99, root: bassPc, tpl: CHORD_TEMPLATES[0] };
  for (const root of pcs) {
    const rel = new Set(pcs.map((pc) => (pc - root + 12) % 12));
    for (const tpl of CHORD_TEMPLATES) {
      let hits = 0;
      for (const iv of tpl.intervals) if (rel.has(iv)) hits++;
      const extra = rel.size - hits;
      const missing = tpl.intervals.length - hits;
      const bassBonus = root === bassPc ? 0.6 : 0;
      const score = hits * 2.0 - missing * 1.6 - extra * 0.9 + bassBonus;
      if (score > best.score) best = { score, root, tpl };
    }
  }

  const rootName = NOTE_NAMES[best.root];
  const slash = best.root !== bassPc && best.tpl.intervals.includes((bassPc - best.root + 12) % 12)
    ? `/${NOTE_NAMES[bassPc]}`
    : '';
  const symbol = `${rootName}${best.tpl.name}${slash}`;
  const ivLabels = { 0: 'R', 2: '2', 3: 'b3', 4: '3', 5: '4', 6: 'b5', 7: '5', 10: 'b7', 11: '7' };
  const intervals = frets.map((f, s) => {
    if (f < 0) return null;
    const semi = ((OPEN_MIDI[s] + f) % 12 - best.root + 12) % 12;
    return ivLabels[semi] || '•';
  });

  return { symbol, quality: `${uniqueNotes.length} notes active`, notes: uniqueNotes, intervals };
}
