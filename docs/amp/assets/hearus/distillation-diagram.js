/** Clean SVG architecture & teacher-student distillation diagram for the voice isolation blog post. */

export function mountDistillationDiagram(root) {
  root.className = 'hu-arch-wrap';
  root.innerHTML = `
<svg viewBox="0 0 860 315" role="img" aria-label="Teacher-student distillation pipeline from offline 200 MB teacher to 14.5 MB on-device mobile student">
  <defs>
    <marker id="hu-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#64748b"/>
    </marker>
    <marker id="hu-arrow-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0d9488"/>
    </marker>
  </defs>

  <!-- Subtle lane backgrounds -->
  <rect x="8" y="10" width="844" height="122" rx="12" fill="#f8fafc" stroke="#e2e8f0"/>
  <text x="24" y="31" font-family="ui-monospace,Menlo,monospace" font-size="11" font-weight="700" fill="#64748b">OFFLINE TRAINING &amp; DISTILLATION (~$47 GPU SPEND)</text>

  <rect x="8" y="152" width="844" height="152" rx="12" fill="#f0fdfa" stroke="#99f6e4"/>
  <text x="24" y="173" font-family="ui-monospace,Menlo,monospace" font-size="11" font-weight="700" fill="#0f766e">LIVE ON-DEVICE MOBILE PIPELINE (22.9 MB TOTAL · 91 MS PER 0.3 S SLICE)</text>

  <!-- Top Row: Datasets -> Teacher -> Training Loss -->
  <rect x="24" y="46" width="194" height="70" rx="10" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="121" y="70" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">English + Bulgarian Mixes</text>
  <text x="121" y="88" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">LibriSpeech · VCTK · Common Voice</text>
  <text x="121" y="103" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#64748b">FLEURS · Noise · Room Echo</text>

  <line x1="218" y1="81" x2="256" y2="81" stroke="#64748b" stroke-width="1.6" marker-end="url(#hu-arrow)"/>

  <rect x="262" y="46" width="236" height="70" rx="10" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="380" y="69" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">Offline Teacher (~200 MB)</text>
  <text x="380" y="87" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">MossFormer2 + FRCRN</text>
  <text x="380" y="102" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#0d9488">Apache-2.0 · Clean target voices</text>

  <line x1="498" y1="81" x2="540" y2="81" stroke="#64748b" stroke-width="1.6" marker-end="url(#hu-arrow)"/>

  <rect x="546" y="46" width="290" height="70" rx="10" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="691" y="69" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">Training Objectives</text>
  <text x="691" y="87" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">Spectrogram match (extra consonant focus)</text>
  <text x="691" y="102" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#64748b">+ WavLM sentence context + Teacher targets</text>

  <!-- Distillation arrow down -->
  <line x1="380" y1="116" x2="380" y2="188" stroke="#0d9488" stroke-width="2" stroke-dasharray="5 3" marker-end="url(#hu-arrow-teal)"/>
  <text x="392" y="146" font-family="ui-monospace,Menlo,monospace" font-size="10.5" font-weight="700" fill="#0f766e">Distills into 14x smaller student</text>

  <!-- Bottom Row: Live Mic -> Student Separator -> Speaker Matcher -> Headphones -->
  <rect x="24" y="194" width="160" height="92" rx="10" fill="#ffffff" stroke="#5eead4"/>
  <text x="104" y="220" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">Phone Mic Input</text>
  <text x="104" y="239" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">1.6 s sliding window</text>
  <text x="104" y="256" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#0f766e">Updated every 0.3 s</text>
  <text x="104" y="272" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#0f766e">Audio -> Spectrogram</text>

  <line x1="184" y1="240" x2="218" y2="240" stroke="#0d9488" stroke-width="1.8" marker-end="url(#hu-arrow-teal)"/>

  <rect x="224" y="194" width="234" height="92" rx="10" fill="#0f172a" stroke="#14b8a6" stroke-width="1.6"/>
  <text x="341" y="219" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#f8fafc">Student Separator Model</text>
  <text x="341" y="238" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#99f6e4">Band-Split Separator (6M params)</text>
  <text x="341" y="256" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#64dfcc">14.5 MB CoreML (Neural Engine)</text>
  <text x="341" y="273" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#cbd5e1">Outputs 2 clean voice tracks</text>

  <line x1="458" y1="240" x2="492" y2="240" stroke="#0d9488" stroke-width="1.8" marker-end="url(#hu-arrow-teal)"/>

  <rect x="498" y="194" width="174" height="92" rx="10" fill="#ffffff" stroke="#5eead4"/>
  <text x="585" y="219" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">WeSpeaker CAM++</text>
  <text x="585" y="238" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">Voiceprint matching</text>
  <text x="585" y="255" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">Solo or mix speakers</text>
  <text x="585" y="272" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#0f766e">+ Mute own voice</text>

  <line x1="672" y1="240" x2="704" y2="240" stroke="#0d9488" stroke-width="1.8" marker-end="url(#hu-arrow-teal)"/>

  <rect x="710" y="194" width="126" height="92" rx="10" fill="#ffffff" stroke="#5eead4"/>
  <text x="773" y="220" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">Headphones /</text>
  <text x="773" y="237" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="13" font-weight="700" fill="#0f172a">Earbuds</text>
  <text x="773" y="257" text-anchor="middle" font-family="-apple-system,Inter,sans-serif" font-size="11" fill="#475569">Smooth stitch</text>
  <text x="773" y="273" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10.5" fill="#0f766e">+ Volume leveler</text>
</svg>
<p class="hu-arch-caption">From an offline 200 MB teacher to a 22.9 MB on-device CoreML and Rust audio pipeline running live on mobile.</p>
`;
}
