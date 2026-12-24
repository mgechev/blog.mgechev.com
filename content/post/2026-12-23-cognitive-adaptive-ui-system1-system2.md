---
author: minko_gechev
categories:
- Machine Learning
- AI
- Web
- UX
date: 2026-12-23T00:00:00Z
draft: false
tags:
- AI
- Machine Learning
- UX
- Adaptive UI
- Gemini
- Behavioral Modeling
title: "Cognitive-Adaptive UIs"
og_image: /assets/dualmind-adaptive-ui/dualmind-og.jpg
url: /2026/12/23/cognitive-adaptive-ui-system1-system2
---

Leading Angular and other Google frameworks over the years, I've spent a lot of time thinking about building useful and engaging user interfaces. For example, I have explored predictive user experiences on the web before - in [Machine Learning-Driven Bundling](https://blog.mgechev.com/2018/03/18/machine-learning-data-driven-bundling-webpack-javascript-markov-chain-angular-react/) and [Guess.js](https://blog.mgechev.com/2018/05/09/introducing-guess-js-data-driven-user-experiences-web/), we used navigation graphs to predict which page a visitor would open next and prefetch its bundles ahead of time. Today, given that we can generate software with inference-speed, I want to explore behavioral-based UI.

Almost every web application we build today still serves the exact same interface to every visitor - regardless of their headspace at that moment. Yet the same person interacts with software in dramatically different ways depending on context. Late on a Friday evening, you might be relaxed, browsing intuitively, and drawn to atmosphere and quick impressions. Ten minutes later, comparing two expensive products or reading an unfamiliar refund policy, you become skeptical, methodical, and detail-oriented.

That led me to prototype the next step in predictive UIs: what if a web framework could infer a user's current cognitive mode directly from subtle browser behavioral signals - pointer kinematics, scroll rhythm, text selections, navigation loops, and optionally `getUserMedia` facial cues - and pair that classifier with Gemini Flash Live to adapt the interface over multiple interactions?

<div class="dm-callout">Needless to say, this can quickly get very creepy. This article explains an idea and shares a prototype. If we want to productionize such a solution, we need to put a lot of emphasis on user privacy, compliance, and ethics.</div>

Instead of a single one-shot layout decision, the application could continuously sense how someone is thinking and tailor visual density, contrast, copy framing, and evaluation tools to match - making the website genuinely more useful so you get the most value out of it in your current state of mind.

<link rel="stylesheet" href="/assets/dualmind-adaptive-ui/live-loop-viz.css?rev=9" />
<div id="dm-live-loop-viz" class="lv-wrap" role="region" aria-label="Live simulation of adapting a website with Gemini Flash Live"></div>

To test the idea beyond toy demos, I built a client-side TypeScript framework paired with three five-screen web applications (an audio storefront, a weekend travel platform, and an independent science publication). You can try the [live demo](https://mgechev.github.io/cognitive-adaptive-ui/) or inspect the [code on GitHub](https://github.com/mgechev/cognitive-adaptive-ui).

## System 1 and System 2

The cognitive frame for this experiment comes from Daniel Kahneman's *[Thinking, Fast and Slow](https://en.wikipedia.org/wiki/Thinking,_Fast_and_Slow)* (2011). Kahneman organizes human cognition around two interacting modes of thought:

- **System 1 (Fast, Intuitive, Associative)** - operates automatically with little conscious effort. In System 1, we rely on impressions, visual fluency, holistic aesthetics, and emotional resonance. We are more lighthearted, open to exploration, and less nitpicky about granular breakdowns - as long as the core story feels coherent and trustworthy.
- **System 2 (Slow, Analytical, Effortful)** - allocates working memory to deliberate verification, comparison, and error checking. In System 2, we are more skeptical, harsh, and methodical. We actively hunt for what is missing from the picture - denominators, sample sizes, hidden fees, trade-offs, and concrete benchmarks.

A crucial nuance from *Thinking, Fast and Slow* is that System 1 and System 2 are not opposing aesthetic personas. System 1 never turns off. It continues generating instant aesthetic trust and perceptual fluency in under 50 milliseconds even when System 2 is fully mobilized.

Not every study cited in *Thinking, Fast and Slow* has aged equally well - several flashy priming effects and the claim that hard-to-read fonts improve reasoning failed large-scale replications. Three core ideas from the book, however, have held up strongly and map directly to how people experience interfaces:

- **Joint vs. separate evaluation (evaluability)** - when you look at a single item in isolation (separate evaluation), unfamiliar numbers are hard to judge. Seeing `0.18%` total harmonic distortion (`THD`) or `-42 dB` noise cancellation on its own tells most people very little, so the brain falls back on easy cues like photography or styling. When items are shown side by side on a shared reference scale (joint evaluation), those same technical numbers immediately become meaningful.
- **WYSIATI (*What You See Is All There Is*) and base rates** - System 1 tends to build a confident story strictly from whatever information is currently visible, without asking what is missing. Seeing a headline price or a generic badge feels complete until System 2 wakes up and starts looking for base rates and missing context: sample sizes, fee breakdowns, confidence intervals, and caveats.
- **Working-memory limits and surprise disruption** - System 2 runs on a small, fragile working-memory buffer. While you are reading or comparing options, your brain holds spatial landmarks in place. Any sudden visual interruption triggers an involuntary attention shift that clears that mental scratchpad.

## Translating research into adaptive interfaces

Applying those three mechanisms directly shapes how the prototype adapts a page:

- **Evaluability through aligned visual scales** - in System 2, cards align the same attributes on proportional bars so trade-offs are readable at a glance without spreadsheets.
- **Countering WYSIATI with denominators and proof** - System 1 always sees honest total prices, return windows, and concise caveats (never hidden traps), while System 2 expands the underlying math, verified review counts, and limitations.
- **Protecting working memory at navigation boundaries** - layout and typography never shift mid-read; adaptations apply cleanly when moving to the next view.
- **Preserving brand identity and contrast** - every site keeps its own polarity, legibility, and layout grammar while shifting intentionally between warm atmospheric serif galleries (System 1) and crisp, left-aligned high-contrast workbenches with tabular metrics (System 2).

For the purposes of this demo, I've exaggerated some of these visual differences to make them more obvious. In practice, System 1 and System 2 UI differences might be more subtle.

<style>
.dm-callout{margin:20px 0 24px;padding:15px 18px;border-radius:8px;background:#f8fafc;color:#334155;font-size:15px;line-height:1.6}
.dm-min-block{margin:24px 0 32px;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif}
.dm-svg{display:block;width:100%;height:auto;background:transparent}
.dm-node{cursor:pointer}
.dm-node:focus-visible{outline:2px solid #0f4c81;outline-offset:2px}
.dm-min-caption{margin:0;font-size:13px;color:#64748b;line-height:1.4;text-align:center}
.dm-pair{margin:22px 0 30px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.dm-pair figure{margin:0;display:grid;gap:7px}
.dm-pair img{display:block;width:100%;height:auto;border-radius:6px;box-shadow:0 8px 24px -16px rgba(15,23,42,.24)}
.dm-pair figcaption{font-size:12px;color:#64748b;text-align:center}
@media (max-width:720px){.dm-pair{grid-template-columns:1fr}}
</style>

### E-Commerce

In System 1, the website opens as a warm alabaster gallery: centered Fraunces serif display typography, a bronze primary call to action (CTA), generous product photography, and mood filters. In System 2, the hero shifts into a crisp left-aligned split layout on cool white with hairline dividers, live Max Price and Min ANC dB sliders, proportional Isolation and Low-Distortion bars, 3-year total cost of ownership, and explicit product trade-offs.

<div class="dm-pair">
  <figure>
    <img src="/assets/dualmind-adaptive-ui/lumina-s1.jpg" alt="E-commerce website in System 1 mode: warm stone atelier layout with centered serif headline and bronze CTA" width="1600" height="1075" fetchpriority="high" />
    <figcaption>System 1 - Warm atelier spotlight</figcaption>
  </figure>
  <figure>
    <img src="/assets/dualmind-adaptive-ui/lumina-s2.jpg" alt="E-commerce website in System 2 mode: crisp white split hero, price and ANC sliders, and aligned metric bars" width="1600" height="1075" loading="lazy" />
    <figcaption>System 2 - Acoustic workbench</figcaption>
  </figure>
</div>

### Travel

The UI shifts from sunlit linen cards with rounded `4:3` editorial photography and escape mood pills in System 1 to a structured fare workbench in System 2. Every System 2 card aligns a proportional fare waterfall bar (base airfare, taxes, and mandatory resort fee), live group total for 1-4 travelers, airport transit minutes, spring rain probability, and cancellation cutoffs.

<div class="dm-pair">
  <figure>
    <img src="/assets/dualmind-adaptive-ui/meridian-s1.jpg" alt="Travel UI in System 1 mode: sunlit linen background, serif titles, and rounded editorial travel cards" width="1600" height="1075" loading="lazy" />
    <figcaption>System 1 - Editorial escape cards</figcaption>
  </figure>
  <figure>
    <img src="/assets/dualmind-adaptive-ui/meridian-s2.jpg" alt="Travel UI in System 2 mode: budget and guest workbench with stacked fare waterfalls and cancellation cutoffs" width="1600" height="1075" loading="lazy" />
    <figcaption>System 2 - Fare &amp; route workbench</figcaption>
  </figure>
</div>

### News

The web app transitions from a warm ivory literary broadsheet with an italic Fraunces masthead and sweeping serif headlines in System 1 to a crisp clinical evidence workbench in System 2 with evidence-grade filtering (`A`, `A-`, `B+`), search across claims and caveats, inline 95% confidence-interval tracks, sample sizes, and DOIs.

<div class="dm-pair">
  <figure>
    <img src="/assets/dualmind-adaptive-ui/pulse-s1.jpg" alt="News web app in System 1 mode: warm ivory literary broadsheet with italic serif nameplate" width="1600" height="1075" loading="lazy" />
    <figcaption>System 1 - Literary broadsheet</figcaption>
  </figure>
  <figure>
    <img src="/assets/dualmind-adaptive-ui/pulse-s2.jpg" alt="News web app in System 2 mode: crisp evidence review with grade filters and visual 95% CI tracks" width="1600" height="1075" loading="lazy" />
    <figcaption>System 2 - Evidence workbench</figcaption>
  </figure>
</div>

## The behavioral model

Classification runs in a lightweight 4-layer client-side pipeline in under `1 ms` inside the browser tab:

<div id="dm-model-diagram" class="dm-min-block" role="region" aria-label="4-layer cognitive model diagram"></div>

Five decisions did most of the heavy lifting:

- **Opt-in camera signals via `getUserMedia`** - when the user explicitly enables the camera, an on-device face landmarker (MediaPipe) captures a 3-second resting baseline and scores only subtle changes above it, such as brow knitting or narrowed eyes during intense reading, without video frames ever leaving the browser.
- **Avoiding feedback loops** - DOM zones describe intrinsic content (`fine-print`, `item-specs`, `pricing-breakdown`), never the currently rendered mode, so expanding System 2 details does not artificially feed more System 2 dwell back into the classifier.
- **Missing signals stay neutral** - unobserved signals (such as mouse trajectories on mobile or an opt-in camera left off) contribute `[0, 0, 0]` log-likelihood ratios and add no weight to confidence, so missing sensors never skew the classification.
- **Activity-conditioned 3-state Hidden Markov Model (HMM)** - a probabilistic sequence model tracking belief across System 1, Balanced, and System 2 over time. Rhythmic scroll progression preserves System 2 belief while you read; 20+ seconds of true inactivity diffuses gently toward `Balanced`.
- **Separating confusion from analytical thinking** - hesitation, rage-scrolling, and repeated edits are tracked in a separate friction score instead of pushing the user into System 2. When someone looks stuck or frustrated, the UI simplifies the copy rather than adding denser specs.

### Live generation sequence with Gemini Flash Live

In a real-world app, you do not want a sudden layout jump mid-read or a round-trip spinner when the user clicks to the next screen. Pairing the cognitive classifier with route prediction (similar to Markov-chain prefetching in Guess.js) lets the client pre-warm Gemini Flash Live in the background as soon as the HMM crosses threshold - caching the adapted UI directive so the next view renders instantaneously on navigation:

<div id="dm-sequence-diagram" class="dm-min-block" role="region" aria-label="UML sequence diagram of predictive pre-warming with Gemini Flash Live"></div>

## Wrapping up

Cognitive-adaptive UIs fit best in multi-screen, high-consideration web apps - commerce, travel booking, financial tools, technical documentation, and long-form publications - where the same person naturally shifts between casual browsing and careful verification across a session. For focused single-purpose utilities (a calendar, a code editor, a spreadsheet), a fixed, muscle-memory layout is almost always better.

Even where the pattern fits well, several practical limitations need to be engineered around before shipping it in production:

- **Latency and caching** - even a fast Flash-class model adds `200-400 ms` per generation. Keeping navigation snappy requires background pre-warming paired with next-route prediction, deterministic local fallbacks on cache misses, and locked structural layout slots so late copy updates never cause layout shifts.
- **User privacy** - fine-grained behavioral signals (scroll cadence, reading hesitation, and especially opt-in `getUserMedia` facial cues) are sensitive telemetry. All sensing and classification should remain 100% on-device inside the browser tab, with camera input strictly opt-in and only compact, non-identifying state and route metadata sent to the LLM.
- **Cold start and noisy inference** - new visitors have no personal baseline yet, and mobile browsers expose fewer interaction signals than desktop. Hysteresis, neutral handling of missing modalities, and an easy manual view toggle keep misclassifications harmless.
- **Spatial stability** - changing an interface too often breaks muscle memory. Limiting adaptation to a small set of discrete modes applied at navigation boundaries keeps the experience predictable.

As a next step, the classifier itself should move from hand-tuned priors to empirical calibration. By collecting privacy-preserving, opt-in telemetry - aggregated behavioral feature windows, route transitions, and explicit manual overrides whenever someone switches views - we can measure which behavioral signals actually correlate with System 1 vs. System 2 intent across real sessions, run deterministic offline replays, and fit calibrated likelihood weights and switching thresholds directly from data.

Bringing predictive path modeling together with on-device cognitive classification points toward web apps that are simply more useful: calm and uncluttered when you are exploring, structured and verifiable the moment you need to dig in, and ready before you even click the next link.

<script type="module">
import { mountLiveLoopViz } from '/assets/dualmind-adaptive-ui/live-loop-viz.js?rev=9';
import { mountDualMindModelDiagram } from '/assets/dualmind-adaptive-ui/model-diagram.js?rev=9';
import { mountSequenceDiagram } from '/assets/dualmind-adaptive-ui/sequence-diagram.js?rev=9';

const liveVizEl = document.getElementById('dm-live-loop-viz');
if (liveVizEl) mountLiveLoopViz(liveVizEl);

const modelEl = document.getElementById('dm-model-diagram');
if (modelEl) mountDualMindModelDiagram(modelEl);

const seqEl = document.getElementById('dm-sequence-diagram');
if (seqEl) mountSequenceDiagram(seqEl);
</script>
