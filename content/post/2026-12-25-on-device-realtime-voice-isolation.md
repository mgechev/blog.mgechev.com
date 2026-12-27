---
author: minko_gechev
categories:
- Machine Learning
- Audio
- Mobile
- Accessibility
date: 2026-12-25T00:00:00Z
draft: false
tags:
- Machine Learning
- Audio
- PyTorch
- CoreML
- ONNX
- SwiftUI
- Accessibility
title: "On-Device Voice Isolation"
og_image: /assets/hearus/og-voice-isolation.png
url: /2026/12/25/on-device-realtime-voice-isolation
---

<div style="padding: 15px; margin-bottom: 20px; border-radius: 5px; background-color:rgb(241 255 240); border: 1px solid #e9e9e9;">
You can find the model and the application on <a href="https://github.com/mgechev/hear-us">GitHub</a>.
</div>

This project is inspired by a very close family member of mine who has hearing problems. In a quiet living room, one-on-one conversations just need sound amplification, which hearing aids handle well. As soon as we sit down in a restaurant or at a family dinner with overlapping voices and background noise, everything still gets tiring to follow. Modern hearing aids do a much better job at reducing background noise than older ones, though they still struggle when multiple people talk at once and can't let you recognize individual voices or choose exactly who you want to hear.

I wanted to see if I could build a mobile app so we can have clear conversations even in noisy rooms. The goal is to run a near-real-time voice isolation model directly on the phone. It separates overlapping voices, recognizes who is talking, lets you focus on one person or mix multiple speakers together, and cancels your own voice so you don't hear a delayed echo of yourself in your headphones.

I trained the model on datasets in English and Bulgarian. As it turns out, the language of the training data matters a lot more for voice isolation than I initially expected - we'll look at why right after the demo.

## Try it in your browser

Below is a mock of the app's interface adapted for this post. Press Play to listen to a noisy room with two people talking at once in English or Bulgarian, then turn on Isolate Voices to strip out the background noise and toggle Speaker 1, Speaker 2, or both together.

The compressed 8.3 MB ONNX model runs directly in your browser and processes the audio locally on your device to produce the separated speaker tracks - both for the English and Bulgarian examples and when you switch to Live Mic with headphones plugged in. If your device does not support running the ONNX model in the browser, the demo automatically falls back to pre-separated audio files so you can still toggle each voice. No audio ever leaves your device.

<link rel="stylesheet" href="/assets/hearus/hearus-demo.css?rev=4" />
<div id="hearus-live-demo" role="region" aria-label="Interactive landscape voice isolation demo in English, Bulgarian, and Live Microphone mode"></div>

## Why language matters

At first glance, voice isolation sounds purely like a sound-filtering problem - separating one person's pitch from another's. If that were all it took, a model trained only on English would work equally well on every language.

In reality, when two people speak over each other in a noisy cafe, their voices overlap across the exact same frequencies. To figure out which split second of sound belongs to Speaker A, Speaker B, or background noise, a neural network relies on how sentences are actually constructed in that language:

- How speech sounds connect to each other. Bulgarian consonant clusters, soft consonants, and vowel reductions flow differently from English ones.
- Rhythm and stress. Following a speaker's cadence across a whole phrase makes it much easier to stay locked onto them through a brief interruption or room echo.
- Sentence context. During training, we also guide the separator with [WavLM](https://huggingface.co/microsoft/wavlm-base-plus), a pretrained speech model that understands spoken sentences. Instead of only trying to match raw sound waves, the model learns to reconstruct coherent speech.

When I first tested an English-only checkpoint on Bulgarian recordings, separation quality dropped noticeably and word endings got clipped. Training on Bulgarian recordings alongside English made Bulgarian conversations much cleaner without hurting English accuracy.

## Existing models

Before training my own model, I checked whether an existing open-source model could already run live on mobile and do a better job. If one already existed, there would be no reason to train a new one.

I tested the top open models from Hugging Face across two approaches: speech separation models (which split a mixed recording into separate tracks for each speaker) and target speaker extraction models (which take a short voice sample of one person and pull out only them).

Every model was tested on the same 45 unseen recordings from the LibriSpeech test set under three scenarios: two people talking in a quiet room, two people talking over heavy background noise, and two people talking in a noisy, echoey room (closest to a real restaurant or living room).

To compare them, I looked at three things on Apple Silicon:

- Processing speed - how long the model takes to process a 0.3-second slice of audio. Anything under 0.3 seconds can keep up with a live conversation; anything slower falls behind.
- Cleanliness gain (measured in decibels, dB) - how much louder the target speaker becomes relative to the noise and other voices. Around +3 dB is a clear improvement, +10 dB is dramatically cleaner, and negative numbers mean the model actually made the audio worse than doing nothing.
- Word clarity (0% to 100%) - an automated intelligibility score (ESTOI) estimating how easy the words are to understand. Higher is better.

<style>
.hu-table-wrap{width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;margin:18px 0 24px;border:1px solid #e2e8f0;border-radius:8px}
.hu-table-wrap table{width:100%;margin:0;border-collapse:collapse;font-size:13.5px}
.hu-table-wrap th,.hu-table-wrap td{padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left;white-space:nowrap}
.hu-table-wrap th{font-size:12px;text-transform:uppercase;letter-spacing:.03em;color:#475569;background:#f8fafc}
</style>

### Live streaming (processing 0.3-second slices)

<div class="hu-table-wrap">

| Model | Size | Time per 0.3 s slice | Live on mobile? | Quiet room (gain / clarity) | Noisy room (gain / clarity) | Echoey noisy room (gain / clarity) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Raw audio (no model) | - | - | Baseline | 0 dB / 56% | 0 dB / 35% | 0 dB / 20% |
| **Our model** | 22.9 MB | 91 ms | Yes | +7.9 dB / 83% | +3.3 dB / 52% | +1.3 dB / 27% |
| Conv-TasNet | 28.5 MB | 103 ms | Yes (copyleft license) | +8.9 dB / 85% | +5.4 dB / 59% | -4.2 dB / 17% |
| WeSep BSRNN | 115 MB | 630 ms | No (2x too slow) | +14.0 dB / 89% | +2.0 dB / 44% | +0.3 dB / 21% |

</div>

### Full-clip offline (processing 4-second clips at once)

<div class="hu-table-wrap">

| Model | Size | Speed | Live on mobile? | Quiet room (gain / clarity) | Noisy room (gain / clarity) | Echoey noisy room (gain / clarity) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Our model** | 22.9 MB | 91 ms per 0.3 s | Yes | +13.4 dB / 86% | +10.1 dB / 59% | +3.4 dB / 33% |
| Conv-TasNet | 28.5 MB | 103 ms per 0.3 s | Yes | +14.7 dB / 87% | +12.7 dB / 68% | +1.7 dB / 23% |
| [REAL-TSE-BSRNN](https://huggingface.co/ferdinandl007/REAL-TSE-BSRNN-CoreML) | 57.2 MB | 668 ms per 8 s window | No (8 s delay) | +13.8 dB / 85% | +4.4 dB / 48% | +1.2 dB / 20% |
| [WeSep BSRNN](https://huggingface.co/yaleh/wesep-bsrnn-ecapa-onnx) | 115 MB | 630 ms per 0.3 s | No (too slow) | +17.7 dB / 92% | +5.0 dB / 47% | +0.4 dB / 24% |
| [MossFormer2](https://huggingface.co/alibabasglab/MossFormer2_SS_16K) | 253 MB | 5.3 s per 4 s clip | No (too slow) | +20.6 dB / 94% | +16.0 dB / 79% | +2.1 dB / 32% |

</div>

Three findings made it clear that I needed to train a custom model:

- The strongest open models can't run live on mobile. Alibaba's [MossFormer2](https://huggingface.co/alibabasglab/MossFormer2_SS_16K) produces impressive offline separation (+20.6 dB in quiet rooms and +16.0 dB in noisy rooms), though it weighs 253 MB and takes over 5 seconds to process a 4-second clip. Both BSRNN models rely on recurrent neural network layers that process audio one step at a time, which don't run well on mobile neural accelerators (like Apple's Neural Engine) and fall back to slow CPU execution.
- The only fast open alternative breaks down in real echoey rooms. [Conv-TasNet](https://huggingface.co/JorisCos/ConvTasNet_Libri2Mix_sepnoisy_16k) is fast enough on CPU and actually beats our model when there is no room echo (+5.4 dB vs +3.3 dB live). Once you add realistic room echo, though, it drops to -4.2 dB and 17% clarity - worse than just listening to the raw microphone (20%). Its CC-BY-SA-4.0 share-alike license also makes mobile app store distribution complicated.
- Training a compact model designed specifically for mobile neural hardware and echoey rooms solved both issues. It stays at 22.9 MB total, processes 0.3 seconds of audio in 91 milliseconds, uses a permissive Apache-2.0 license, and keeps the highest word clarity of any tested model in echoey rooms (33% offline and 27% live).

## Building the model

Instead of training a massive separator from scratch on a GPU cluster, I used knowledge distillation (often called teacher-student training). The idea is simple: you run a large, slow teacher model offline to generate clean separated audio from noisy mixes, then train a much smaller student model to reproduce those outputs fast enough for a phone. The entire training and distillation run cost about $47 on rented RTX 4090 GPUs.

<img src="/assets/hearus/distillation.svg" alt="Teacher-student distillation diagram from a 200 MB offline teacher to a 14.5 MB mobile student" style="display: block; width: 100%; max-width: 680px; margin: 24px auto;" />

### Teacher model

Rather than training a teacher myself, I combined proven open-source Apache-2.0 models into a 200 MB offline pipeline:

- [MossFormer2](https://huggingface.co/alibabasglab/MossFormer2_SS_16K) (from Alibaba's [ClearerVoice-Studio](https://github.com/modelscope/ClearerVoice-Studio)) to split overlapping speech into separate voice tracks.
- [FRCRN](https://github.com/modelscope/ClearerVoice-Studio) to strip out remaining background noise and room echo.
- [WeSpeaker CAM++](https://huggingface.co/Wespeaker/wespeaker-voxceleb-campplus) to compute voiceprints (compact numerical fingerprints of a speaker's voice) so we can tell who is talking on each track.

This offline teacher is way too slow to run live on a phone, though it produces very clean reference tracks for training a lightweight student.

### Training data

To prepare the student for messy real-world rooms instead of studio-clean recordings, I mixed multi-speaker clips across both languages with heavy acoustic variation:

- English speech from LibriSpeech and VCTK (covering diverse accents and microphones). We keep all evaluation speakers strictly out of training so the test measures how well the model generalizes to voices it has never heard before, rather than memorizing specific speakers from the training set.
- Bulgarian speech from Mozilla Common Voice and Google FLEURS, combined into overlapping two-speaker mixes with unseen Bulgarian speakers held out for testing for the same reason.
- Everyday background noise (from the WHAM! dataset), speakers overlapping at different loudness levels, and simulated room echoes ranging from small bedrooms to echoey cafes.

### Student model

Incoming audio is sliced into short 1.6-second overlapping windows (updated roughly three times per second) and converted into a spectrogram - a two-dimensional map showing how strong each sound frequency is at each moment in time.

<img src="/assets/hearus/model-architecture.svg" alt="Layer-by-layer architecture diagram of the 8-block Band-Split Voice Isolation model" style="display: block; width: 100%; max-width: 720px; margin: 24px auto;" />

From left to right, each window passes through four stages:

- Band split (gray layer). Instead of treating all 257 frequency bins equally, this layer groups them into 41 frequency bands - narrow bands in the lower and middle range where human voices carry vowels and consonants, and wider bands higher up. That cuts down computation while keeping speech crisp.
- Frequency attention (8 red layers). At each moment in time, this attention layer compares all 41 frequency bands against each other. Because one person's voice creates a distinct stack of harmonics across frequencies, comparing bands vertically helps the model figure out which frequencies belong to the same speaker.
- Time attention and local convolution (8 green layers). Right after each frequency layer, a time layer scans horizontally across the 1.6-second window. Self-attention follows each speaker smoothly from word to word, while a small local convolution sharpens fast consonant attacks and transitions. Because both layers run in parallel across the window with no step-by-step recurrent loops, the entire 6-million-parameter model maps cleanly to Apple's Neural Engine, exports to 14.5 MB in CoreML, and processes a 0.3-second slice in 91 milliseconds.
- Dual output head (blue layers). After repeating the frequency and time pair eight times, two parallel output layers merge the 41 bands back into two full spectrograms - one for Speaker 1 and one for Speaker 2 - and convert them back into clean audio waveforms.

Since the network outputs two separate voice tracks without knowing which person belongs in slot 1 versus slot 2, we train it using Permutation-Invariant Training: on each training example, the loss tries both possible assignments of the two outputs to the two real speakers and optimizes the better match.

My first version scored well on standard audio benchmarks, though when I put on headphones and actually listened, voices sounded quiet and muffled. In the second version, I changed the training loss to pay extra attention to high-frequency consonants (sounds like "s", "f", "t", and "k" that people with hearing loss struggle with most) and added the WavLM speech-context loss mentioned earlier. That fixed the volume drop, made speech sound much clearer and more natural, and pushed the 14.5 MB student past its own 200 MB teacher in noisy, echoey test rooms.

### Recognizing speakers and muting your own voice

Because the separator outputs two clean voice tracks rather than locking onto a single voice inside the neural network, multi-speaker mixing comes out naturally:

- Every half-second or so, a small companion model (WeSpeaker CAM++, 8.4 MB) computes a voiceprint for each active track and matches it against voices you've saved on your phone. New voices only appear as session guests after two consistent detections, so a stray cough or background sound doesn't create fake speakers.
- In the app, you can tap one person to hear only them, pick multiple people to mix their clean voices together, or leave All Voices on to hear everyone without background noise.
- If you record 4 seconds of your own voice once, the app recognizes when you are speaking and mutes your own voice completely so you don't hear a distracting echo of yourself in your headphones.

## The app

To test the model in real conversations, I wrapped the Rust audio engine and CoreML model in a native SwiftUI mobile app (alongside a desktop build). Everything runs locally on the phone - no accounts, no cloud servers, and no audio leaves your device.

The entire codebase - training and distillation scripts, model export pipeline, Rust audio engine, and mobile app - is open source on [my GitHub account](https://github.com/mgechev/hear-us). It is still a work in progress and needs plenty of real-world polishing.

## Wrapping up

Building this showed me how close a small distilled model trained for under $50 can get to 200 MB offline voice separators - small and fast enough to run live on mobile, in both English and Bulgarian, while keeping every voiceprint private on-device.

Using the app in real rooms also made the next steps clear:

- Lower latency for lip-sync. Right now there is about half a second of delay between someone speaking and hearing them in your headphones, mostly because the model processes audio in overlapping chunks. That works fine for listening, though it is noticeable when watching someone's lips move across a table. Redesigning the model to process tiny slices immediately without waiting for future audio (aiming for under 30 milliseconds) is the biggest next step.
- Harder real-world environments. Improving performance in loud restaurants, echoey kitchens, wind, and group conversations with three or more people talking at the same time.
- Pushing voice isolation further. Training on larger multilingual datasets, improving room-echo simulation, and tying more closely into mobile microphone beamforming and wireless earbud routing.

If you're interested in on-device audio ML or hearing accessibility, feel free to check out the code on [GitHub](https://github.com/mgechev/hear-us).

<script type="module">
import { mountHearUsDemo } from '/assets/hearus/hearus-demo.js?rev=12';

const demoEl = document.getElementById('hearus-live-demo');
if (demoEl) mountHearUsDemo(demoEl, '/assets/hearus');
</script>
