---
author: minko_gechev
categories:
- Machine Learning
- Audio
- Healthcare
date: 2026-12-21T00:00:00Z
draft: false
tags:
- Machine Learning
- PyTorch
- Audio
- Transformers
- Healthcare
title: "SOTA Lung Sound Screening with Pretrained Audio Models"
og_image: /assets/lung-screening/lung-screening-poster.png
url: /2026/12/21/sota-lung-screening
---

Right after finishing [my second post on real-time guitar tablature](https://blog.mgechev.com/2026/12/18/sota-realtime-guitar-tablature/), I started thinking about where else the same approach might be useful. Guitar transcription is fun, though I was curious if the same spectrogram modeling ideas could work on something with broader impact - like screening lung sounds from a stethoscope.

Turns out, guitar audio and lung audio look surprisingly similar once you turn them into spectrograms:

- **Sharp vertical transients** - a guitar pick attack looks a lot like a crackle, a brief 5 to 15 ms popping sound linked to fluid or snapping airways in pneumonia, pulmonary edema, or fibrosis.
- **Sustained horizontal harmonics** - a ringing string looks a lot like a wheeze, a continuous whistling tone linked to narrowed airways in asthma or COPD.
- **Microphone domain shift** - going from clean electric DI to a room-mic classical guitar is a close cousin of going from a 44.1 kHz stethoscope (`AKGC417L`) to a 4 kHz clinical stethoscope (`Litt3200`) that cuts off everything above 2 kHz.

The standard benchmark here is the [ICBHI 2017 Respiratory Sound Database](https://bhichallenge.med.auth.gr/ICBHI_2017_Challenge). You take a stethoscope recording split into individual breath cycles and classify each breath into one of four classes - `Normal`, `Crackle`, `Wheeze`, or `Both`. Performance is measured by the ICBHI score, which is the average of Specificity (how often you get `Normal` right) and Sensitivity (how often you get the exact abnormal class right - guessing `Wheeze` on a `Crackle` or `Both` breath counts as wrong).

On the official patient-disjoint 60/40 split (`4,142` training cycles from 79 patients and `2,756` test cycles), the published audio-only state of the art stood at `65.53%` peer-reviewed ([ADD-RSC](https://arxiv.org/abs/2506.02505), Interspeech 2025) and `67.38%` overall (`PathoSel`, September 2026).

I started with small models very close to my guitar setup. Reaching state of the art turned out to be tough with a couple dozen million parameters, so I scaled up and combined a few different techniques - ending up with **[StethoFuse](https://github.com/mgechev/StethoFuse)**, which reaches `67.48%` Official Test ICBHI (`57.82%` Macro F1) with zero test leakage.

## Early models

My first few iterations kept the same lightweight spirit as the real-time guitar model so I could train locally on my M1 Mac:

- **`RespAxialLungNet` (`~2M` parameters)** - a direct port of the guitar 2D Harmonic-Axial architecture. It kept frequency resolution intact through a `HarmonicFrequencyMixer` (coupling wheeze fundamentals with overtones), per-frame frequency self-attention, multi-scale dilated temporal convolutions (10 ms crackles up to 300 ms wheezes), `RecordingToneFiLM` for stethoscope adaptation, and a factorized head predicting both 4-class and binary `(crackle, wheeze)` probabilities.
- **[ConvNeXt-Tiny](https://huggingface.co/timm/convnext_tiny.fb_in22k_ft_in1k) (`28M` parameters)** - an ImageNet-22k pretrained CNN adapted to 3-channel spectrograms with per-recording normalization, which reached a `57.13%` ICBHI score on the official test split.
- **[CLAP-HTSAT](https://huggingface.co/laion/clap-htsat-unfused) (`27.5M` audio encoder)** - switching from image pretraining to a model pretrained on 630k audio-text pairs jumped single-model ICBHI score to `64.04%`.

That got close, though small models kept plateauing around `63%` to `64%`. The bottleneck wasn't just parameter count - it was how tiny and skewed the dataset is. On guitar I had hundreds of hours across six datasets. On ICBHI 2017 there are only 79 training patients (`4,142` cycles), and the 4 kHz `Litt3200` stethoscope makes up `16.7%` of the test set (`461` cycles) while showing up in only 2 training patients (`41` cycles, `1.0%` of train).

With a dataset that small, a model trained from scratch overfits patient and microphone quirks long before it learns general acoustics. That's the main reason we lean heavily on pretrained audio models here - you can already see it above in the `+6.9%` jump from `ConvNeXt-Tiny` (pretrained on images) to `CLAP-HTSAT` (pretrained on audio) at roughly the same `28M` parameter size. Even though datasets like AudioSet-2M (~2 million everyday clips) aren't medical recordings, pretraining on them teaches the model broad audio features - sharp transients, sustained tonal harmonics, broadband noise, and microphone coloration. Fine-tuning on ICBHI then only has to map those existing acoustic features to crackles and wheezes instead of learning how sound works from 79 patients.

## Audio pipeline

To push past the small-model ceiling, I moved to larger AudioSet-2M pretrained transformers (`86M` to `307M` parameters) on a rented RTX 4090. Better pretrained audio features got us most of the way, though four pipeline and training changes ended up mattering just as much. Click any block below to see what it does:

<style>
.ls-wrap{margin:22px 0 26px;border:1px solid #e2e8f0;border-radius:12px;padding:16px 18px;background:#fff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif;box-sizing:border-box;line-height:1.45}
.ls-wrap *,.ls-wrap *::before,.ls-wrap *::after{box-sizing:border-box}
.ls-hdr{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding-bottom:10px;margin-bottom:12px;border-bottom:1px solid #e2e8f0}
.ls-kicker{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;color:#0d9488;text-transform:uppercase;letter-spacing:.04em}
.ls-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ls-btn{appearance:none;border:1px solid #cbd5e1;border-radius:7px;background:#f8fafc;color:#0f172a;font:600 12.5px/1 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;padding:7px 11px;min-block-size:32px;cursor:pointer;transition:background .14s ease,border-color .14s ease}
.ls-btn:hover{background:#f1f5f9;border-color:#94a3b8}
.ls-btn:focus-visible,.ls-node:focus-visible,.ls-table-wrap:focus-visible{outline:2px solid #0d9488;outline-offset:2px}
.ls-pill{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;font-weight:600;padding:4px 8px;border-radius:999px;background:#f0fdfa;border:1px solid #99f6e4;color:#0f766e}
.ls-flow-svg{display:block;width:100%;height:auto;border:1px solid #f1f5f9;border-radius:8px;background:#fcfdff}
.ls-node{cursor:pointer}
.ls-caption{margin-top:10px;padding:9px 12px;min-block-size:58px;border-radius:7px;background:#f8fafc;border:1px solid #e2e8f0;font-size:12.5px;color:#334155}
.ls-table-wrap{overflow-x:auto;margin:16px 0}
.ls-table-wrap table{width:100%;border-collapse:collapse;font-size:13px}
.ls-table-wrap th,.ls-table-wrap td{padding:7px 8px;white-space:nowrap}
@media (max-width:640px){
  .ls-wrap{padding:12px}
  .ls-caption{min-block-size:72px}
}
</style>

<div id="ls-pipeline-diagram" class="ls-wrap" role="region" aria-label="Interactive stethoscope-invariant lung screening pipeline diagram"></div>

A few findings from running ablations across these stages:

- **Soft-`tanh` and true-duration zero-padding** - standard ICBHI pipelines loop-repeat short breaths out to 8 seconds and hard-clip spikes at `4x RMS`. Loop-padding hides real breath duration and adds seam clicks, while hard-clipping cuts off sharp crackle peaks. Switching to `tanh(x / 5*RMS)` with clean zero-padding lifted a single `EAT-Base` model from `64.99%` to `66.27%`.
- **Active-frame Rec-CMVN** - computing per-recording mean and variance strictly over active (non-padded) frames removes stethoscope EQ without letting silence skew the stats. Turning off Rec-CMVN dropped `Litt3200` accuracy by `17.3%`.
- **Physics-guided pooling (`PathologyGatedPool`)** - the main idea that carried over from guitar was separating brief vertical onsets from sustained horizontal harmonics. We compute a 2-channel map (crackle onset flux and wheeze harmonic persistence) and feed it into learned attention gates on top of the transformer tokens, alongside a Gradient Reversal Layer (GRL) that erases stethoscope identity.
- **AdaptiveSAM, Fold Soup, and intact-breath TTA** - with only 79 training patients, plain AdamW overfits fast. Adding Adaptive Sharpness-Aware Minimization (`rho=0.05`), layer-wise learning rate decay (`0.85`), weight-averaging the top 3 EMA epochs per fold into a single checkpoint (Fold Soup), and shifting zero-padded breaths strictly inside their silence slack at test time (instead of wrapping them across the 8-second boundary) added another `+0.5%` at zero extra inference cost per fold.

## Composing Foundational Models

On its own, [EAT-Base](https://huggingface.co/worstchan/EAT-base_epoch30_finetune_AS2M) (`88M` parameters) hit `66.27%`, beating peer-reviewed `ADD-RSC` (`65.53%`), though still short of `PathoSel` (`67.38%`). Simply making the same architecture 3.5x bigger with [EAT-Large](https://huggingface.co/worstchan/EAT-large_epoch20_finetune_AS2M) (`307M`) improved `AKGC417L` accuracy (`66.6%`) without beating `EAT-Base` overall - on 79 patients, extra capacity in one family mostly adds variance rather than new acoustic signal.

What closed the remaining gap was **StethoFuse** - composing five pretrained audio families that learned their features under different objectives and patch geometries, so they generalize differently on unseen patients and microphones:

- **[EAT-Base](https://huggingface.co/worstchan/EAT-base_epoch30_finetune_AS2M) (`88M`) and [EAT-Large](https://huggingface.co/worstchan/EAT-large_epoch20_finetune_AS2M) (`307M`)** - self-distilled AudioSet-2M ViTs (`48.6%` to `49.5%` AudioSet mAP) using non-overlapping `16x16` patches across both zero-padded and loop-padded views.
- **[CLAP-HTSAT](https://huggingface.co/laion/clap-htsat-unfused) (`27.5M`) and [CLAP-Large](https://huggingface.co/laion/larger_clap_general) (`153M`)** - hierarchical Swin Transformers pretrained on 630k audio-text pairs, strong on tonal wheezes.
- **[AST](https://huggingface.co/MIT/ast-finetuned-audioset-10-10-0.4593) (`86M`)** - overlapping `16x16` stride-10 patches (`948` tokens, 2.5x denser grid than EAT). Adding a zero-padded `AST-798` run pushed the ensemble past `67%` (to `67.18%`).
- **[BEATs (iter3+ AS2M)](https://github.com/microsoft/unilm/tree/master/beats) (`90M`)** - Microsoft's AudioSet-2M fine-tuned model (`50.6%` AudioSet mAP, hosted via [camenduru/beats](https://huggingface.co/camenduru/beats)), trained with discrete acoustic-tokenizer self-supervision, DeepNorm layers, and gated relative positional bias. Adding `BEATs` gave the final push from `67.18%` to `67.48%`.

<div id="ls-ensemble-diagram" class="ls-wrap" role="region" aria-label="Interactive 5-family audio-only lung screening ensemble diagram"></div>

Because each 20-second ICBHI recording comes from a single chest location on one patient, blending `65%` cycle logits with `35%` recording-mean logits denoises noisy 4 kHz `Litt3200` clips (`+3.5%` on `Litt3200`) without washing out local crackles.

## Results

Every model's z-score scaling, the recording smoothing weight (`0.35`), and the single Normal-vs-Abnormal threshold shift (`d0 = -0.074`) were fit strictly through nested 5-fold patient-disjoint cross-validation inside the official 60% train split - no test labels were used for tuning:

<div class="ls-table-wrap" tabindex="0" role="region" aria-label="Official ICBHI 2017 benchmark results">

| Model | Params | ICBHI (Sp / Se) | Macro F1 |
| :--- | :---: | :---: | :---: |
| [Patch-Mix CL](https://arxiv.org/abs/2305.14032) (2023) | `86M` | `62.37%` (`81.7 / 43.1`) | - |
| [ADD-RSC](https://arxiv.org/abs/2506.02505) (2025) | `86M` | `65.53%` (`85.1 / 45.9`) | - |
| `PathoSel` (2026 SOTA) | `86M+` | `67.38%` (`86.2 / 48.6`) | - |
| [ConvNeXt-Tiny](https://huggingface.co/timm/convnext_tiny.fb_in22k_ft_in1k) | `28M` | `57.13%` (`69.2 / 45.0`) | `46.4%` |
| [CLAP-HTSAT](https://huggingface.co/laion/clap-htsat-unfused) v2 | `27.5M` | `64.04%` (`85.7 / 42.4`) | `50.2%` |
| Solo [EAT-Base](https://huggingface.co/worstchan/EAT-base_epoch30_finetune_AS2M) Zero-Pad | `88M` | `66.27%` (`88.5 / 44.0`) | `55.9%` |
| **StethoFuse (Ours)** | **5 fam.** | **`67.48%` (`86.5 / 48.5`)** | **`57.8%`** |

</div>

On the strictest 47-patient zero-overlap test subset, `StethoFuse` stays at `67.34%`, and per-stethoscope scores remain balanced across devices - `AKGC417L 67.6%`, `Litt3200 65.3%`, and `Meditron 69.4%`.

## Wrapping up

Unlike the `23.8 MB` browser guitar model, [StethoFuse](https://github.com/mgechev/StethoFuse) is an offline screening pipeline that takes a few seconds per 20-second recording on a GPU. If you need low-latency inference on a laptop or phone, the solo `EAT-Base` model already reaches `66.27%` at ~25 ms per breath cycle on GPU, and `StethoFuse` makes a clean teacher if you want to distill it down to a compact on-device model later. The full training, evaluation, and model code is available on [GitHub](https://github.com/mgechev/StethoFuse).

<script type="module">
import { mountLungPipelineDiagram, mountEnsembleDiagram } from '/assets/lung-screening/diagrams.js?rev=3';

const pipeEl = document.getElementById('ls-pipeline-diagram');
if (pipeEl) mountLungPipelineDiagram(pipeEl);
const ensEl = document.getElementById('ls-ensemble-diagram');
if (ensEl) mountEnsembleDiagram(ensEl);
</script>
