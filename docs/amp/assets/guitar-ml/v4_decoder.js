/** Stateful Beam Fretboard Tracker, high-certainty display stabilizer, and 21-template chord namer. */

export const OPEN_MIDI = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4
export const GUITAR_MIN_MIDI = 40;
export const NUM_STRINGS = 6;
export const NUM_PITCHES = 49;
export const MAX_FRET = 19;
export const SILENT = 20;

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const INTERVAL_LABELS = ['R', 'b2', '2', 'b3', '3', '4', 'b5', '5', '#5', '6', 'b7', '7'];

// Mirrors src/guitar_ml/decoding/chords.py (21 templates with optional 5ths for guitar shell voicings)
const CHORD_TEMPLATES = [
  { suffix: '', quality: 'major', req: [0, 4, 7], opt: [], prio: 1.00 },
  { suffix: 'm', quality: 'minor', req: [0, 3, 7], opt: [], prio: 1.00 },
  { suffix: '5', quality: 'power', req: [0, 7], opt: [], prio: 0.96 },
  { suffix: '7', quality: 'dom7', req: [0, 4, 10], opt: [7], prio: 0.99 },
  { suffix: 'maj7', quality: 'maj7', req: [0, 4, 11], opt: [7], prio: 0.99 },
  { suffix: 'm7', quality: 'min7', req: [0, 3, 10], opt: [7], prio: 0.99 },
  { suffix: 'mMaj7', quality: 'minMaj7', req: [0, 3, 11], opt: [7], prio: 0.92 },
  { suffix: 'dim', quality: 'dim', req: [0, 3, 6], opt: [], prio: 0.94 },
  { suffix: 'dim7', quality: 'dim7', req: [0, 3, 6, 9], opt: [], prio: 0.95 },
  { suffix: 'm7b5', quality: 'half-dim', req: [0, 3, 6, 10], opt: [], prio: 0.95 },
  { suffix: 'aug', quality: 'aug', req: [0, 4, 8], opt: [], prio: 0.93 },
  { suffix: 'sus2', quality: 'sus2', req: [0, 2, 7], opt: [], prio: 0.95 },
  { suffix: 'sus4', quality: 'sus4', req: [0, 5, 7], opt: [], prio: 0.95 },
  { suffix: '7sus4', quality: '7sus4', req: [0, 5, 10], opt: [7], prio: 0.93 },
  { suffix: 'add9', quality: 'add9', req: [0, 2, 4, 7], opt: [], prio: 0.96 },
  { suffix: 'madd9', quality: 'madd9', req: [0, 2, 3, 7], opt: [], prio: 0.94 },
  { suffix: '6', quality: 'maj6', req: [0, 4, 7, 9], opt: [], prio: 0.95 },
  { suffix: 'm6', quality: 'min6', req: [0, 3, 7, 9], opt: [], prio: 0.94 },
  { suffix: '9', quality: 'dom9', req: [0, 2, 4, 10], opt: [7], prio: 0.94 },
  { suffix: 'maj9', quality: 'maj9', req: [0, 2, 4, 11], opt: [7], prio: 0.94 },
  { suffix: 'm9', quality: 'min9', req: [0, 2, 3, 10], opt: [7], prio: 0.94 },
];

// Mirrors WINNING_BEAM_CONFIG in src/guitar_ml/live/ensemble_backend.py
const BEAM_CFG = {
  beamWidth: 8,
  topKPerString: 3,
  maxCandidates: 24,
  silentLogitBias: -0.20,
  pitchLogitWeight: 0.35,
  offsetThreshold: 0.70,
  onsetGuardThreshold: 0.42,
  offsetPenalty: 1.8,
  sameFretHoldBonus: 0.50,
  samePitchSwitchPenalty: 1.90,
  handMoveCost: 0.09,
  maxComfortableSpan: 4,
  spanOverflowCost: 0.90,
  duplicatePitchPenalty: 3.50,
  handEmaAlpha: 0.25,
};

// Mirrors CERTAINTY_PRESETS["high"] in src/guitar_ml/decoding/stability.py
const STAB_HIGH = {
  enterConfidence: 0.68,
  onsetEnterConfidence: 0.52,
  exitConfidence: 0.34,
  switchConfidence: 0.85,
  onsetThreshold: 0.35,
  minStableFrames: 6,
  relativeCertaintyRatio: 0.68,
  dedupeSamePitch: true,
};

export function midiToName(midi) {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function sigmoid(x) {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, x))));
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
  const inv = 1 / (sum + 1e-12);
  for (let i = 0; i < 21; i++) out[i] *= inv;
  return out;
}

function logSoftmax21Into(src, srcOff, dst, dstOff) {
  let maxV = -Infinity;
  for (let i = 0; i < 21; i++) if (src[srcOff + i] > maxV) maxV = src[srcOff + i];
  let sum = 0;
  for (let i = 0; i < 21; i++) sum += Math.exp(src[srcOff + i] - maxV);
  const logZ = maxV + Math.log(sum + 1e-12);
  for (let i = 0; i < 21; i++) dst[dstOff + i] = src[srcOff + i] - logZ;
}

/** Combine fret logits, onset-guarded offset suppression, and soft pitch log-odds. */
function prepareBeamScores(frameLogits, onsetLogits, offsetLogits, pitchLogits, numFrames) {
  const scores = new Float32Array(numFrames * NUM_STRINGS * 21);
  const onsetProbs = new Float32Array(numFrames * NUM_STRINGS);
  const tmp = new Float32Array(21);

  for (let t = 0; t < numFrames; t++) {
    const pOff = t * NUM_PITCHES;
    for (let s = 0; s < NUM_STRINGS; s++) {
      const fOff = (t * NUM_STRINGS + s) * 21;
      const onP = sigmoid(onsetLogits[t * NUM_STRINGS + s]);
      onsetProbs[t * NUM_STRINGS + s] = onP;
      const offP = offsetLogits ? sigmoid(offsetLogits[t * NUM_STRINGS + s]) : 0;
      const releasePen = offP >= BEAM_CFG.offsetThreshold && onP < BEAM_CFG.onsetGuardThreshold
        ? BEAM_CFG.offsetPenalty * offP
        : 0;

      const basePitch = OPEN_MIDI[s] - GUITAR_MIN_MIDI;
      for (let f = 0; f < SILENT; f++) {
        let v = frameLogits[fOff + f] - releasePen;
        if (pitchLogits) {
          const pIdx = Math.min(NUM_PITCHES - 1, basePitch + f);
          v += BEAM_CFG.pitchLogitWeight * pitchLogits[pOff + pIdx];
        }
        tmp[f] = v;
      }
      tmp[SILENT] = frameLogits[fOff + SILENT] + BEAM_CFG.silentLogitBias;
      logSoftmax21Into(tmp, 0, scores, fOff);
    }
  }
  return { scores, onsetProbs };
}

/** Prune 21^6 voicings per frame down to top-scoring acoustic chord candidates. */
function enumerateFrameVoicings(scores, frameBase) {
  let beam = [{ sc: 0, frets: [] }];
  for (let s = 0; s < NUM_STRINGS; s++) {
    const rowOff = frameBase + s * 21;
    // Find top-K fret indices + always include SILENT
    const idx = [];
    for (let f = 0; f < 21; f++) idx.push(f);
    idx.sort((a, b) => scores[rowOff + b] - scores[rowOff + a]);
    const cands = idx.slice(0, BEAM_CFG.topKPerString);
    if (!cands.includes(SILENT)) cands.push(SILENT);

    const next = [];
    for (let b = 0; b < beam.length; b++) {
      const item = beam[b];
      for (let c = 0; c < cands.length; c++) {
        const fret = cands[c];
        next.push({ sc: item.sc + scores[rowOff + fret], frets: item.frets.concat(fret) });
      }
    }
    next.sort((a, b) => b.sc - a.sc);
    beam = next.slice(0, BEAM_CFG.maxCandidates);
  }
  return beam;
}

function voicingErgonomicCost(frets) {
  let minF = 99, maxF = 0, frettedN = 0;
  let cost = 0;
  const seen = new Set();
  for (let s = 0; s < NUM_STRINGS; s++) {
    const f = frets[s];
    if (f === SILENT) continue;
    if (f > 0 && f <= MAX_FRET) {
      frettedN++;
      if (f < minF) minF = f;
      if (f > maxF) maxF = f;
    }
    const midi = OPEN_MIDI[s] + f;
    if (seen.has(midi)) cost += BEAM_CFG.duplicatePitchPenalty;
    else seen.add(midi);
  }
  if (frettedN >= 2 && maxF - minF > BEAM_CFG.maxComfortableSpan) {
    cost += BEAM_CFG.spanOverflowCost * (maxF - minF - BEAM_CFG.maxComfortableSpan);
  }
  return cost;
}

function transitionScore(prevHyp, frets, onsetProbs, tBase) {
  let bonus = 0;
  const prevPitches = new Map();
  for (let s = 0; s < NUM_STRINGS; s++) {
    if (prevHyp.frets[s] !== SILENT) prevPitches.set(OPEN_MIDI[s] + prevHyp.frets[s], s);
  }
  let frettedSum = 0, frettedN = 0;
  for (let s = 0; s < NUM_STRINGS; s++) {
    const f = frets[s];
    if (f === SILENT) continue;
    if (f > 0 && f <= MAX_FRET) { frettedSum += f; frettedN++; }
    if (f === prevHyp.frets[s]) {
      bonus += BEAM_CFG.sameFretHoldBonus;
    } else {
      const prevS = prevPitches.get(OPEN_MIDI[s] + f);
      if (prevS !== undefined && prevS !== s && onsetProbs[tBase + s] < BEAM_CFG.onsetGuardThreshold) {
        bonus -= BEAM_CFG.samePitchSwitchPenalty;
      }
    }
  }
  let newCenter = prevHyp.handCenter;
  if (frettedN > 0) {
    const meanF = frettedSum / frettedN;
    bonus -= BEAM_CFG.handMoveCost * Math.abs(meanF - prevHyp.handCenter);
    newCenter = (1 - BEAM_CFG.handEmaAlpha) * prevHyp.handCenter + BEAM_CFG.handEmaAlpha * meanF;
  }
  return { bonus, newCenter };
}

/** Decode `[T, 6, 21]` logits via StatefulBeamFretboardTracker Viterbi beam search. */
export function decodeBeamSequence(frameLogits, onsetLogits, offsetLogits, pitchLogits, numFrames, initState = null) {
  const { scores, onsetProbs } = prepareBeamScores(frameLogits, onsetLogits, offsetLogits, pitchLogits, numFrames);
  const initFrets = initState?.frets
    ? initState.frets.map((f) => (f < 0 ? SILENT : f))
    : [SILENT, SILENT, SILENT, SILENT, SILENT, SILENT];
  let beam = [{ score: 0, frets: initFrets, handCenter: initState?.handCenter ?? 3.0 }];
  const backpointers = new Array(numFrames);

  for (let t = 0; t < numFrames; t++) {
    const voicings = enumerateFrameVoicings(scores, t * NUM_STRINGS * 21);
    const ergCosts = voicings.map((v) => voicingErgonomicCost(v.frets));
    const candidates = new Map();

    for (let p = 0; p < beam.length; p++) {
      const hyp = beam[p];
      for (let v = 0; v < voicings.length; v++) {
        const { sc, frets } = voicings[v];
        const { bonus, newCenter } = transitionScore(hyp, frets, onsetProbs, t * NUM_STRINGS);
        const tot = hyp.score + sc - ergCosts[v] + bonus;
        const key = frets.join(',');
        const prev = candidates.get(key);
        if (!prev || tot > prev.tot) candidates.set(key, { tot, newCenter, prevIdx: p, frets });
      }
    }

    const ranked = Array.from(candidates.values())
      .sort((a, b) => b.tot - a.tot)
      .slice(0, BEAM_CFG.beamWidth);
    const maxSc = ranked[0].tot;
    backpointers[t] = ranked.map((r) => ({ prevIdx: r.prevIdx, frets: r.frets, handCenter: r.newCenter }));
    beam = ranked.map((r) => ({ score: r.tot - maxSc, frets: r.frets, handCenter: r.newCenter }));
  }

  const rawFrets = new Array(numFrames);
  const centers = new Float32Array(numFrames);
  let cur = 0;
  for (let t = numFrames - 1; t >= 0; t--) {
    const bp = backpointers[t][cur];
    rawFrets[t] = bp.frets;
    centers[t] = bp.handCenter;
    cur = bp.prevIdx;
  }
  return { rawFrets, onsetProbs, centers };
}

/** Suppress transient single-string fret flashes shorter than minFrames (mirrors stability.py). */
function suppressShortRuns(stable, minFrames) {
  if (minFrames <= 1 || !stable.length) return;
  const n = stable.length;
  for (let s = 0; s < NUM_STRINGS; s++) {
    let t = 0;
    while (t < n) {
      const val = stable[t][s];
      let end = t + 1;
      while (end < n && stable[end][s] === val) end++;
      if (val !== SILENT && end - t < minFrames) {
        const left = t > 0 ? stable[t - 1][s] : SILENT;
        const right = end < n ? stable[end][s] : SILENT;
        const fill = left === right ? left : SILENT;
        for (let k = t; k < end; k++) stable[k][s] = fill;
      }
      t = end;
    }
  }
}

/** High-certainty Schmitt-trigger display stabilizer (exact port of src/guitar_ml/decoding/stability.py). */
export function stabilizeForDisplay(frameLogits, rawFrets, onsetProbs, numFrames, options = {}) {
  const cfg = { ...STAB_HIGH, ...options };
  let locked = options.initialLockedFrets
    ? options.initialLockedFrets.map((f) => (f < 0 ? SILENT : f))
    : [SILENT, SILENT, SILENT, SILENT, SILENT, SILENT];

  const allProbs = new Array(numFrames);
  const stable = new Array(numFrames);

  for (let t = 0; t < numFrames; t++) {
    const frameProbs = new Array(NUM_STRINGS);
    for (let s = 0; s < NUM_STRINGS; s++) {
      frameProbs[s] = softmax21(frameLogits, (t * NUM_STRINGS + s) * 21);
    }
    allProbs[t] = frameProbs;

    const next = locked.slice();
    for (let s = 0; s < NUM_STRINGS; s++) {
      const cand = rawFrets[t][s];
      const cur = locked[s];
      const hasOnset = onsetProbs[t * NUM_STRINGS + s] >= cfg.onsetThreshold;
      const enterThr = hasOnset ? cfg.onsetEnterConfidence : cfg.enterConfidence;

      if (cur === SILENT) {
        if (cand !== SILENT && frameProbs[s][cand] >= enterThr) next[s] = cand;
      } else if (cand === cur || cand === SILENT) {
        // Hold currently locked fret until its OWN probability drops below exitConfidence
        if (frameProbs[s][cur] < cfg.exitConfidence) next[s] = SILENT;
      } else {
        const candP = frameProbs[s][cand];
        const curP = frameProbs[s][cur];
        if (hasOnset && candP >= cfg.onsetEnterConfidence) next[s] = cand;
        else if (candP >= cfg.switchConfidence && curP < cfg.exitConfidence) next[s] = cand;
        else if (curP < cfg.exitConfidence) next[s] = SILENT;
      }
    }

    if (cfg.dedupeSamePitch) {
      const pitchBest = new Map();
      for (let s = 0; s < NUM_STRINGS; s++) {
        const f = next[s];
        if (f === SILENT || f > MAX_FRET) continue;
        const midi = OPEN_MIDI[s] + f;
        const score = frameProbs[s][f] + (locked[s] === f ? 0.12 : 0);
        const existing = pitchBest.get(midi);
        if (!existing) {
          pitchBest.set(midi, { score, s });
        } else if (score > existing.score) {
          next[existing.s] = SILENT;
          pitchBest.set(midi, { score, s });
        } else {
          next[s] = SILENT;
        }
      }
    }

    if (cfg.relativeCertaintyRatio > 0) {
      let maxConf = 0, activeN = 0;
      for (let s = 0; s < NUM_STRINGS; s++) {
        if (next[s] !== SILENT) {
          activeN++;
          if (frameProbs[s][next[s]] > maxConf) maxConf = frameProbs[s][next[s]];
        }
      }
      if (activeN >= 2) {
        const floor = maxConf * cfg.relativeCertaintyRatio;
        for (let s = 0; s < NUM_STRINGS; s++) {
          const f = next[s];
          if (f === SILENT || locked[s] === f) continue;
          if (frameProbs[s][f] < floor && onsetProbs[t * NUM_STRINGS + s] < cfg.onsetThreshold) {
            next[s] = SILENT;
          }
        }
      }
    }

    stable[t] = next;
    locked = next;
  }

  suppressShortRuns(stable, cfg.minStableFrames);

  return stable.map((row, t) => {
    const outFrets = row.map((f) => (f === SILENT ? -1 : f));
    const outConfs = row.map((f, s) => (f === SILENT ? 0 : allProbs[t][s][f]));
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
    };
  });
}

/** Run full beam decoding + high-certainty display stabilization on `[T, ...]` logits. */
export function decodeBeamAndStabilize(
  frameLogits,
  onsetLogits,
  offsetLogits,
  pitchLogits,
  numFrames,
  options = {},
) {
  const { rawFrets, onsetProbs, centers } = decodeBeamSequence(
    frameLogits,
    onsetLogits,
    offsetLogits,
    pitchLogits,
    numFrames,
    options.prevState ?? null,
  );
  const frames = stabilizeForDisplay(frameLogits, rawFrets, onsetProbs, numFrames, {
    initialLockedFrets: options.prevState?.frets ?? null,
    minStableFrames: options.minStableFrames ?? STAB_HIGH.minStableFrames,
  });
  for (let t = 0; t < frames.length; t++) frames[t].handCenter = centers[t];
  return frames;
}

/** Backwards-compatible wrapper for callers expecting the previous signature. */
export function decodeV4Window(
  _bpFeatures,
  frameLogits,
  pitchLogits,
  onsetLogits,
  numFrames = 100,
  prevState = null,
  offsetLogits = null,
  minStableFrames = STAB_HIGH.minStableFrames,
) {
  return decodeBeamAndStabilize(frameLogits, onsetLogits, offsetLogits, pitchLogits, numFrames, {
    prevState,
    minStableFrames,
  });
}

/** Identify chord symbol & per-string interval labels (exact port of src/guitar_ml/decoding/chords.py). */
export function identifyChord(frets) {
  const active = [];
  for (let s = 0; s < NUM_STRINGS; s++) {
    const f = frets[s];
    if (f >= 0 && f <= MAX_FRET && f !== SILENT) active.push({ s, f, midi: OPEN_MIDI[s] + f });
  }
  if (!active.length) {
    return { symbol: '-', quality: 'Listening...', notes: [], intervals: Array(NUM_STRINGS).fill(null) };
  }

  active.sort((a, b) => a.midi - b.midi);
  const bassPc = active[0].midi % 12;
  const bassName = NOTE_NAMES[bassPc];
  const uniqueNotes = [...new Set(active.map((a) => midiToName(a.midi)))];
  const pcs = [...new Set(active.map((a) => a.midi % 12))];

  if (pcs.length === 1) {
    return {
      symbol: bassName,
      quality: 'Single note',
      notes: uniqueNotes,
      intervals: frets.map((f) => (f >= 0 && f !== SILENT ? 'R' : null)),
    };
  }

  let best = null;
  for (const rootPc of pcs) {
    const rel = new Set(pcs.map((pc) => (pc - rootPc + 12) % 12));
    for (const tpl of CHORD_TEMPLATES) {
      if (!tpl.req.every((iv) => rel.has(iv))) continue;
      const allowed = new Set([...tpl.req, ...tpl.opt]);
      let extra = 0, matched = 0;
      for (const iv of rel) {
        if (allowed.has(iv)) matched++;
        else extra++;
      }
      if (extra > 1) continue;
      let score = tpl.prio * 10.0 - extra * 3.5 + matched * 0.6;
      if (rootPc === bassPc) score += 1.4;
      if (extra === 0) score += 1.2;
      if (!best || score > best.score) best = { score, rootPc, suffix: tpl.suffix, quality: tpl.quality };
    }
  }

  let rootPc = bassPc, suffix = '', quality = 'cluster';
  if (best) {
    rootPc = best.rootPc;
    suffix = best.suffix;
    quality = best.quality;
  } else {
    const relBass = new Set(pcs.map((pc) => (pc - bassPc + 12) % 12));
    if (relBass.size === 2 && relBass.has(4)) { suffix = '(no5)'; quality = 'major-dyad'; }
    else if (relBass.size === 2 && relBass.has(3)) { suffix = 'm(no5)'; quality = 'minor-dyad'; }
  }

  const slash = rootPc !== bassPc ? `/${bassName}` : '';
  const symbol = `${NOTE_NAMES[rootPc]}${suffix}${slash}`;
  const intervals = frets.map((f, s) => {
    if (f < 0 || f === SILENT) return null;
    return INTERVAL_LABELS[((OPEN_MIDI[s] + f) % 12 - rootPc + 12) % 12] || '•';
  });

  return { symbol, quality, notes: uniqueNotes, intervals };
}
