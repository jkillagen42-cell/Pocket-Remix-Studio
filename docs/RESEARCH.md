# Technical research and architecture decisions

Research date: December 2026. This document records what was checked before implementation and where the unavoidable limits are. It distinguishes official documentation from benchmarks measured on other hardware.

## 1. Spotify: playback and control, not remixing

### What Spotify officially permits

- **Web Playback SDK**: creates a Spotify Connect device in the browser and streams Spotify content. Requires **Spotify Premium**; "mobile only types of premium subscriptions are excluded". Supported in Chrome, Firefox, Safari and Edge on Android, iOS, macOS, Windows and Linux. On iOS, playback does not start automatically after transferring playback; the user must interact with SDK events to play.
  - Source: <https://developer.spotify.com/documentation/web-playback-sdk> and <https://developer.spotify.com/documentation/web-playback-sdk/howtos/web-app-player>
- **Web API start/resume playback**: `PUT /me/player/play` only works for Premium users and targets an active device. The policy page states the Spotify Platform **cannot be used to develop applications that alter Spotify content**, cannot synchronize Spotify recordings with visual media, and cannot be used for non-interactive broadcasting. Streaming integrations have separate commercial-use restrictions.
  - Source: <https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback>
- The Web Playback SDK docs explicitly require Spotify's prior written approval for commercial projects.
  - Source: <https://developer.spotify.com/documentation/web-playback-sdk> (Legal section)

### Consequence

Spotify streams are DRM-protected; the Web Audio graph receives an opaque stream controlled by the Spotify player. Even if a browser exposed an analyser, you could not lawfully alter Spotify content, export it, isolate stems or run a remix engine over it. Pocket Remix Studio therefore:

1. Uses the official Web API for playlist/liked/search browsing, playback control and device selection.
2. Loads the official Web Playback SDK on an explicit user action ("Use This Browser"), and reports SDK errors rather than pretending playback is local.
3. Keeps Spotify audio completely out of the four-stem engine. The app says this in the Spotify tab and guide.
4. Imports only files the user owns or is authorized to remix from Files or the optional local server library.

This is not a temporary limitation that more code could bypass. It is a Spotify platform/legal boundary.

## 2. iOS / Safari web-audio limits

### PWA installation
- iOS does not show an install prompt. The user must open the page in Safari, tap Share → Add to Home Screen, and launch from the icon. Splash screens and icons are controlled by meta tags and `apple-touch-icon`; this app includes them.
- Service workers and AudioWorklet require a secure context (HTTPS, or localhost). A plain LAN HTTP address is not enough on iOS, which is why the local server instructions insist on an HTTPS route (Tailscale/Cloudflare or a trusted local certificate).

### Background and lock screen
- iOS Safari suspends `AudioContext` when a page is backgrounded or the screen locks. Plain HTML `<audio>` playback can keep going and can expose lock-screen controls via Media Session, but real-time Web Audio processing does not.
- Safari/WebKit bugs report an AudioContext staying silent after a home-screen PWA returns from the background until the context is resumed or the page is reloaded. This app resumes the context on visibility changes and on the first user gesture after returning; it cannot override iOS's background suspension.
- Practical result: live four-stem remixing is a foreground activity. Playback before locking will pause/suspend on lock; recording while locked is not supported.

### AudioWorklet
- AudioWorklet runs DSP on the audio rendering thread and is supported in modern Safari on iOS, but only in a secure context. Older posts report AudioWorklet pages failing over plain HTTP and Safari-specific AudioWorklet bugs. The engine loads both worklets separately and reports fallback state rather than failing silently.
- Key lock is implemented with a streaming granular pitch shifter: native `playbackRate` controls tempo, and the worklet applies the inverse pitch compensation plus the user's semitone offset. This needs no full-song copies, only a 4,096-frame ring buffer per stem. If the worklet cannot load, the UI reports turntable-linked tempo/pitch instead.

### Autoplay and Bluetooth
- Audio cannot start without a user gesture; the Launch button exists specifically to satisfy that policy.
- Bluetooth audio is routed by iOS; apps cannot bypass its codec latency. A2DP latency is commonly in the 120–250 ms range. The app quantizes pad starts to the beat grid so a delayed hit still lands musically; wired headphones give the tightest feel.

### PWA caveats found in research
- iOS installs PWAs manually, not with a prompt.
- Push notifications require iOS 16.4+ and a home-screen app; this app does not use push.
- Storage eviction can happen under pressure; the app calls `navigator.storage.persist()` only when saving is requested and reports storage estimate in Settings. Offline audio should still be treated as replaceable.
- MediaRecorder audio support varies by Safari version. The app probes `audio/mp4` then WebM/Opus; WAV export is the reliable fallback.

Sources:
- WebKit bug 261554: AudioContext suspended in background: <https://bugs.webkit.org/show_bug.cgi?id=261554>
- WebKit bug 291892: AudioContext silent after PWA returns: <https://bugs.webkit.org/show_bug.cgi?id=291892>
- iOS PWA/Web Audio analysis: <https://github.com/jeffvli/feishin/issues/2769>
- iOS web-app audio and screen lock: <https://connorontheweb.com/web-app-audio-background-screen-lock>

## 3. Stem separation: options and why the split architecture

### Models considered

| Option | Quality / cost | Licence | Suitability here |
| --- | --- | --- | --- |
| **Meta Demucs v4 / htdemucs** | Official README reports **9.00 dB SDR** on MUSDB HQ (9.20 dB with fine-tuning/sparse attention). Separates drums, bass, vocals, other. | MIT | Best open-source quality/simplicity trade-off. Used by the optional local server. |
| htdemucs_ft | Fine-tuned bag; README says roughly 4× slower than htdemucs. | MIT | Higher quality option, but slower and heavier; available via `PRS_MODEL=htdemucs_ft`. |
| htdemucs_6s | Adds guitar + piano; README notes piano is not great. | MIT | Extra stems not needed for this 4-stem console. |
| mdx_q / mdx_extra_q | Quantized models, smaller download, slightly lower quality. | MIT | Useful for weak GPUs; selectable via `PRS_MODEL`. |
| Spleeter | Older; about 5.9 dB overall SDR in the Demucs comparison table. | MIT | Lower quality than Demucs; not used. |
| Open-Unmix | About 5.3 dB SDR in the same table. | MIT | Lower quality; not used. |

Sources:
- Demucs README (model comparison, memory notes, CLI, licence): <https://github.com/facebookresearch/demucs>
- Demucs Python API and callback progress fields: <https://raw.githubusercontent.com/facebookresearch/demucs/main/docs/api.md> and `demucs/api.py`

### Running Demucs on RTX 3060 Ti / RTX 2070 8 GB

The Demucs README states:
- At least 3 GB GPU RAM is needed.
- About 7 GB is required with default arguments.
- Add `--segment SEGMENT` to reduce memory; Hybrid Transformer models support a maximum segment of 7.8 s; a smaller segment is recommended if memory is tight.
- CPU processing is roughly 1.5× the track duration (their broad statement; actual hardware varies).

Design used:
- Single worker, one job at a time. This avoids doubling VRAM on an 8 GB card.
- Segment default **7 s** (integer CLI/API value, under the 7.8 s cap), overlap 0.25, shifts 1. Fine-tuned bag is available but slower.
- On CUDA out-of-memory, the server retries with a smaller segment (5 s or less), then falls back to CPU rather than leaving the job dead.
- The server caches by SHA-256 content hash in `server/data/cache/<hash>-<model>/`; reloading a previously separated file is a server cache hit with no GPU work.
- Upcoming files are queued in the background while the first track is already being played; the queue panel is visible in Music.
- 44.1 kHz stereo WAV stems are written, matching Demucs's model sample rate. They are transferred over LAN/tunnel and decoded by Safari on the iPhone.

### Why not run Demucs inside the iPhone browser?

Official-source browser ONNX packages exist, and they are real rather than vapourware:

- **demucs-onnx** publishes HT-Demucs ONNX exports and a browser demo using `onnxruntime-web`. The fp16-weights variants are ~136–166 MB (fp32 is larger). The model graph is fixed at exactly 7.8 s stereo 44.1 kHz (`343,980` samples), so longer songs need overlap-add chunking.
- Their published performance notes: single-threaded WASM on an **Apple M4 Pro** took about 6 s per 7.8 s chunk; with four threads about 2.5 s; mobile devices are "slower (~5–10 s per chunk on iPhone 15 Pro)". Multi-threaded WASM requires cross-origin isolation (COOP/COEP headers), which a GitHub Pages/PWA host must supply.
- Sources: <https://stemsplit.github.io/demucs-onnx/browser/> and <https://stemsplit.github.io/research/model-comparison/>

Estimate for an iPhone 11 (A13, older and less memory than an iPhone 15 Pro):
- A 3-minute song is about 23 chunks of 7.8 s. At 10–20 s per chunk on an A13, that is roughly **4–8 minutes** of compute, plus a 166 MB model download, plus the memory of the ONNX runtime and audio buffers. Multi-threaded WASM is unlikely to be enabled under the PWA's preview host without COOP/COEP.
- That is too slow for "automatically separate when I add a song" and risky for Safari's per-tab memory on an iPhone 11. It would also be a large binary asset to cache, and its MIT/Apache licences would need to ship with attribution.

Decision:
- **Instant split on the iPhone** for zero-wait remixing: a real DSP heuristic written in this project (center extraction with side suppression, band-limited vocal estimate, transient-gated drums, low-band bass and residual other). It is fast, offline and honest about not being AI.
- **Neural Demucs on the local PC** for quality, with cache and background queue.
- **In-browser neural ONNX is not bundled**, but the research above explains exactly why and what it would take. This is marked experimental/not included rather than claimed.

### Instant split details

The on-device split is not a dummy:
1. Mid/side center estimate with side-energy suppression for the vocal image.
2. A transient envelope (fast vs slow envelope) used to gate percussive content.
3. Native OfflineAudioContext biquad passes for low band (two cascaded 150 Hz low-passes), high band (two cascaded high-passes) and center band (185 Hz high-pass, 2.1 kHz presence, 5.8 kHz low-pass).
4. Per-sample balance: transient low energy moves into drums, sustained low band stays in bass, center band is gated to reduce transients for vocals, and `other = mix − vocals − drums − bass` so the four stems sum to the original before faders/FX.
5. Samples are float32 Web Audio buffers at the context rate; dominant peaks are preserved, and each stem is written unnormalised so the sum relationship remains. Master compression and safety gain prevent clipping in the mix.

Expected limitations: centered instruments can leak into vocals; stereo-wide mixing weakens center extraction; fast transient gating can soften attacks; residual "other" can contain anti-phase bleed. This is why the server option is prominent and why the UI labels every track as Instant or Neural.

## 4. Beat detection and synchronization

Options researched:
- `web-audio-beat-detector`: MIT, Web Audio API based, sample/energy autocorrelation; good for electronic music, not as heavy as full spectral methods.
- `realtime-bpm-analyzer`: BPM for files/streams with Web Audio; useful for real-time, more complex API.
- `aubio` / `aubiojs`: established onset/tempo algorithms, but adds a WASM/emscripten dependency and GPL-related licence considerations.
- `Essentia.js`: broad analysis and pretrained models, but large and AGPL/commercial licensing needs checking.

Decision: a dependency-free detector in `js/beat-detector.js` to keep the PWA a single auditable offline bundle. It computes an energy-envelope onset function at ~100 frames/s, autocorrelates lags for 62–200 BPM, adds harmonic reinforcement at 2×/3× lag, applies a broad 112 BPM prior, refines the peak with parabolic interpolation and folds to 70–180 BPM, then finds beat phase by maximizing onset energy on the grid. Tap tempo takes a trimmed median of the last intervals.

Limits: tempo detection is a heuristic. Dense mixes, rubato, half-time feels and intros can confuse it. That is why BPM Edit and Tap are always available in Advanced mode, and why every loop/cue/sample action is grid-relative. BPM detection runs on the local Web Audio buffer, never on Spotify audio.

## 5. Tempo/pitch architecture

Libraries considered:
- **SoundTouchJS** (LGPL-2.1): WSOLA/phase-vocoder, real-time pitch and tempo; strong mature option, but adds a comparatively large dependency and licence obligations.
- **Rubber Band WASM** (GPL for the open version): high quality, heavy binary, GPL implications.
- **Tone.js** (MIT): convenient scheduling and effects, but still relies on underlying Web Audio and adds a large abstraction layer; not needed for a compact stem instrument.
- **Native HTMLMediaElement `preservesPitch`**: can do key lock with `playbackRate` on media elements, but four synchronized stem elements plus live looping/cues/effects was less deterministic than a shared audio graph.

Decision:
- Web Audio graph for sources, gains, filters, delays, convolution, dynamics and meters.
- Native `AudioBufferSourceNode.playbackRate` for tempo (sample-accurate transport).
- A custom **granular AudioWorklet pitch shifter** per stem for key lock. It takes the already tempo-shifted stream and shifts its pitch by `pitchRatio / tempo` with a phase-offset two-tap Hann-squared overlap-add. Ring buffer only 4,096 frames per channel; no full-song copy; pitch and tempo are independent. During vinyl brake the pitch shifter is deliberately not updated for the brake factor, so the brake slows and drops pitch like a stopped record.
- When key lock is unavailable, the engine falls back honestly: `playbackRate = tempo × pitchRatio`, which is turntable-linked and changes both speed and pitch. The UI says so.

Offline WAV bounce shares the FX rack builder with live playback. It renders native tempo into an OfflineAudioContext, then applies the same two-tap granular algorithm offline with latency trim to preserve key and the Pitch slider. The live bitcrusher uses bit-depth quantization plus sample-rate reduction in an AudioWorklet; OfflineAudioContext does not load the same worklet path in this build, so the bounce uses an amplitude-quantizing WaveShaper approximation and says so.

## 6. Effects and clipping

- Per-target racks: each of Mix, Vocals, Drums, Bass and Other has its own reverb, echo, delay, low-pass, high-pass, distortion, bass boost, flanger, bitcrusher and vinyl stages. Filters/bass boost are always-on transparent series nodes; the other stages are equal-power dry/wet parallel paths.
- Tempo-synced Echo (dotted 1/8 = 0.75 beat) and Delay (1 beat) update their delay times when tempo or BPM changes.
- Reverb uses a generated stereo decaying-noise impulse (1.8 s) in a ConvolverNode. When its amount is zero, the rack disconnects the convolver input so five racks do not burn CPU convolving silence.
- Clipping prevention: master DynamicsCompressor `-9 dB` threshold, knee 8, ratio 14, fast attack 0.002 s; after master gain there is an automatic safety trim that steps down when measured peak exceeds 0.962 and recovers slowly only when peaks are comfortably below 0.84. A UI badge shows LIMITING when active. Offline bounce applies the same compressor and normalizes to 0.98 if the rendered peak exceeds the ceiling.
- Vinyl brake: hold pad scales native rate to 0.55; pitch shifter intentionally leaves brake pitch drop in place; release restores 1.0. The FX "Vinyl" amount is a separate adjustable low-pass/high-pass/crackle coloration.

## 7. Waveform, pads and quantized transport

- Peaks are computed once per stem (900 columns, sampled peaks over the buffer) and cached in memory. The static waveform (stem-colored overlay + beat grid) is rendered to an offscreen canvas; the visible canvas only blits that image and draws the loop region and playhead each frame. This keeps playback smooth on an A13.
- Quantized actions schedule a restart at the next grid boundary: stop current sources at `when`, start new sources at the same `when` with the mapped loop start/offset. Native source loops handle the in-loop playback sample-accurately; JS only computes the boundary time. `requestAnimationFrame` commits scheduled transitions and detects natural end.
- Hold pads (beat repeat 1/4, stutter 1/16, drum roll 1/8, fast roll 1/32) trigger a temporary quantized loop and exit it at the loop boundary on release. If released before the quantized start, the pending transition is cancelled and playback continues from the current position.
- Hot cues are stored in source seconds and snapped to the grid when set (press-and-hold); triggering while playing quantizes the jump to the next grid boundary. Sample pads capture a 1-beat mix slice (current fader/mute/solo balance, loop-wrapped, edge-faded), then trigger one-shots into the master sum quantized to the next beat.
- Loop region drag snaps to 1/4 beat when quantize is on, and is free when quantize is off.

## 8. Verification results and remaining device checks

The app was published to the private preview and exercised in the chat's iPhone WebKit browser. The browser identified itself as iPhone OS 18.7 / AppleWebKit 605.1.15. This is a real device WebKit preview, not a desktop emulator.

Verified:

- Launch initializes the engine, loads both worklets (`keyLock: true`, bitcrusher worklet) and automatically synthesizes/loads the 19.2 s demo at 100 BPM.
- Tempo 110% and Pitch +2 semitones reach the engine and BPM reads 110, with key lock active.
- Per-target reverb (Vocals 40%) reaches the engine rack; "Dub Chamber" preset sets expected Mix/Vocals/Bass/Drums values; Undo restores the prior state.
- Clicking a 1-beat loop pad creates a 0.6 s loop, marks the pad active; clicking it again clears the loop and the pad highlight. Hold-loop start/exit scheduling was tested directly (1/16 beat hold = 56 ms at 133.6 BPM; exit requests a scheduled transition with no loop).
- Sample capture stores 28,800 frames at 48 kHz (0.6 s = one beat at 100 BPM), marks the pad READY and stops capture mode.
- A saved session writes 678 bytes of JSON state and reloads with track, grid, mixer, FX, cues and pad layout (tested with the demo).
- Offline WAV export renders 19.2 s stereo to a 3,686,444-byte RIFF/WAVE file in about 1–2 s on this WebKit build. The UI export presented the file in Sessions with a working Download button.
- End-to-end file import: a 3.6 MB WAV `File` was created, dispatched through the real file input, decoded, BPM-detected, split into four Instant DSP stems, saved into IndexedDB, listed in the Offline Library, and reloaded from the Offline Library in 308 ms. The reload path reconstructed the source Blob from an ArrayBuffer.
- Settings diagnostics reports engine state, 48 kHz sample rate, worklet status, recorder MIME, offline render availability, storage estimate and latest take.

Observations and workarounds:

- In the automated preview the WebKit view kept `AudioContext.state === "suspended"` even after `resume()` resolved, including after the page was brought on screen; a plain `<audio>` element also did not advance in that automated session. Therefore audible real-time playback and live MediaRecorder chunks could not be confirmed here; they must be tried in a normal visible browser session (Safari or the home-screen app). The app now tells the user if Play leaves the context suspended. The WAV export path (OfflineAudioContext), sample capture/JS DSP and all decoding/splitting ran successfully.
- IndexedDB transactions can be frozen while the page is backgrounded; when woken they complete. The app now stores audio as an ArrayBuffer rather than a Blob, retries transient aborts, and has a 4.5 s transaction timeout so an error is reported instead of hanging the overlay. With the page active, a 3.6 MB write took ~30 ms and a read ~30 ms.
- BPM detector on synthetic click tracks: true 90 → 89.8, 100 → 100.1, 128 → 127.8, 140 → 139.8; beat offsets landed within ~40 ms. On the syncopated demo mix exported and re-imported, it read 133.6 BPM instead of 100. Manual Tap/Edit BPM is therefore part of the UI, and the demo uses its known exact grid.
- The in-app browser does not expose a service worker in this environment, so installability and offline app-shell caching must be checked from Safari's own Add to Home Screen installation.

Still requires the user's hardware:

- Physical Bluetooth/headphone latency and subjective real-time audio feel on the iPhone 11.
- Demucs separation speed/VRAM on the RTX 3060 Ti and RTX 2070.
- A signed-in Spotify account, real Web API browsing and Web Playback SDK playback.
- Live MediaRecorder take with the app visible and audio context running.

## 8b. Measured/estimated performance

- Demo synthesis: 8 bars / 19.2 s / 48 kHz in the tested WebKit build loaded in ~1.2–1.5 s including engine + worklet initialization, demo synthesis, four stem buffers, waveform peak computation and UI wiring.
- Instant DSP split: in the background test browser, decode + detection + split + library save + full payload decode took roughly 2–4 s end-to-end for a 19.2 s 48 kHz stereo WAV; exact foreground timing needs a stopwatch test, as the preview throttles work when backgrounded.
- Offline bounce: 1.87 s measured for the first direct render of the 19.2 s demo (the UI export button's wait step completed in ~0.9 s after prior runs/caching). Estimates for a 3-minute song at 48 kHz scale linearly unless key-lock pitch shifting is active.
- Memory: four float32 stereo stems use about 254 MB for 3 minutes at 44.1 kHz (about 300 MB at 48 kHz). The reverse toggle adds a second copy only when used. Decoded source buffers and temporary separation buffers raise peak usage during load; very long songs may approach Safari's per-tab memory limits. The demo at 19.2 s is far smaller (about 59 MB for four stereo stems at 48 kHz).
- Live meters/waveform: five analyser reads of 512 samples per ~32 ms and one offscreen-canvas blit per frame. This is intentionally light; exact foreground frame rate on the iPhone 11 still needs a visual check.
- Latency: the Web Audio interactive context plus the pitch-shifter grain (2,048 samples, about 43–46 ms at 48 kHz, with the initial latency trimmed for offline bounce) adds a small delay to key-locked playback. Pad hits remain quantized to the beat. Physical Bluetooth latency dominates.
- Demucs on 8 GB: README-sourced ~7 GB default, so segment 7 and one-at-a-time are the safeguards. A 3-minute song on a 3060 Ti/2070 is expected to take tens of seconds rather than minutes, but exact timing depends on driver, model cache, exact GPU and power limits. This has not been run on the user's PCs here.

What to measure with the app visible on the actual iPhone 11:

1. Tap Play → time to first audible sample; drag faders while playing and listen for dropouts.
2. Tap a loop pad off-beat and check that the jump lands on the next beat; repeat with Quantize off.
3. Record a 2-minute take with the screen on, stop, confirm the audio player plays it and the downloaded file opens in Files.
4. Export a 3-minute WAV and confirm the file downloads and plays in Files/Spotify local files (not as a Spotify stream).
5. Turn on Reverse on a 4–5-minute song and watch for memory pressure/reload.
6. With the local server, preprocess two files and confirm the second load is a cache hit.

## 9. Licences and attribution

- Demucs: MIT, Meta Research (not maintained upstream; a community fork exists). Server calls it as an installed dependency; no Demucs code is vendored in the PWA.
- PyTorch, FastAPI, Uvicorn, python-multipart: BSD/MIT-style licences.
- The PWA itself uses no third-party JavaScript libraries; all engine, detector, separation and UI code is original to this project.
- Icons were generated as simple placeholders via placehold.co during the build. Replace `icons/*.png` with final artwork before publishing if desired.

## 10. Source list

- Spotify Web Playback SDK: <https://developer.spotify.com/documentation/web-playback-sdk>
- Spotify Web Playback SDK web-player how-to: <https://developer.spotify.com/documentation/web-playback-sdk/howtos/web-app-player>
- Spotify start/resume playback reference and platform policy notes: <https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback>
- Demucs README: <https://github.com/facebookresearch/demucs>
- Demucs API docs: <https://github.com/facebookresearch/demucs/blob/main/docs/api.md>
- demucs-onnx browser support and mobile performance: <https://stemsplit.github.io/demucs-onnx/browser/>
- HTDemucs model comparison: <https://stemsplit.github.io/research/model-comparison/>
- WebKit AudioContext suspension bug: <https://bugs.webkit.org/show_bug.cgi?id=261554>
- WebKit PWA AudioContext silence bug: <https://bugs.webkit.org/show_bug.cgi?id=291892>
- iOS PWA audio root-cause notes: <https://github.com/jeffvli/feishin/issues/2769>
- Web Audio beat detection background: <https://github.com/chrisguttandin/web-audio-beat-detector> and <https://github.com/dlepaux/realtime-bpm-analyzer>
