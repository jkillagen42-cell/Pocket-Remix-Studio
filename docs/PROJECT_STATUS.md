# Pocket Remix Studio — Project Status

Last verified build: initial release in the iPhone WebKit preview (iPhone OS 18.7, AppleWebKit 605.15 / Mobile, 48 kHz AudioContext).

## Progress snapshot

**Initial requested scope: 100% implemented.** The app is a working installable PWA with a real Web Audio engine, not a UI mockup.

| Area | Progress | State |
| --- | --- | --- |
| Installable PWA shell, portrait/landscape, safe areas | Complete | Built; manual Add to Home Screen needed on iOS. |
| Four-stem console, faders, mute/solo, meters, waveform, transport | Complete | Graph/export verified; audible real-time playback needs a visible Safari/home-screen session (see known issues). |
| Independent tempo/pitch key lock | Complete | AudioWorklet pitch shifter verified loading; tempo/pitch state verified. |
| Loops, custom regions, hot cues, sample pads, hold FX | Complete | Loop/cue/sample scheduling and UI verified. |
| Ten FX per target, master EQ, limiter, undo/reset, presets | Complete | Rack wiring, per-target values, preset apply and Undo verified; WAV bounce verified. |
| Sessions, recording, WAV export | Complete | Session save/reload and WAV bounce verified; live MediaRecorder needs a visible foreground take. |
| Offline Library, IndexedDB, local file import | Complete | End-to-end import, ArrayBuffer storage and reload verified. |
| Instant DSP stem split | Complete | End-to-end WAV import/split verified; heuristic quality, not AI. |
| Optional local Demucs server | Code complete | Not executed on the user's Windows/Linux PC yet. |
| Spotify PKCE + Web API + Web Playback SDK | Code complete | UI and empty-ID validation verified; real login/playback requires the user's Client ID and Premium. |
| Documentation, research, tests, roadmap | Complete | This repository contains all of them. |

## Verified tests and measurements

Run in the iPhone WebKit preview:

- Launch + demo: engine initialized, both worklets loaded (`keyLock: true`), demo `Neon Nights (Original Demo)` synthesized and loaded at 100 BPM, 19.2 s.
- Tempo 110% + Pitch +2 semitones: engine received `tempo=1.1`, `pitchSemitones=2`; effective BPM read 110; key lock active.
- FX: Vocals reverb 40% reached the engine; `Dub Chamber` preset set Mix echo 0.36 and Vocals reverb 0.22; Undo restored the prior values.
- Loop pad: 1-beat loop at 100 BPM = 0.6 s; pad marked active; second tap cleared loop and active state.
- Hold loop: 1/16-beat hold at 133.6 BPM = 56 ms; exit requested a scheduled transition with no loop.
- Sample pad: captured 28,800 frames at 48 kHz (0.6 s, one beat at 100 BPM), marked READY, exited capture mode.
- Session: saved 678 bytes of JSON state; sessions list rendered; reload path available.
- WAV bounce: 19.2 s stereo, 3,686,444 bytes, `RIFF/WAVE`, about 1–2 s; Sessions UI showed the take and Download.
- Offline import: 3.6 MB WAV `File` from a real input change event → decode → BPM detection → Instant DSP split → IndexedDB save → Offline Library listing → offline reload in 308 ms.
- BPM detector on synthetic clicks: true 90 → 89.8; 100 → 100.1; 128 → 127.8; 140 → 139.8. Beat offsets within ~40 ms. On the syncopated demo's exported mix it read 133.6 BPM instead of 100; manual Tap/Edit is provided and the demo uses its exact 100 BPM grid.

The browser-run test page is at [tests/index.html](../tests/index.html) (open it from the same HTTPS preview origin). **All 5 tests passed in the iPhone WebKit preview**: helper functions; 100/128 BPM click-track detection (100.2 and 127.8 BPM, offsets 0.200/0.190 s); demo stem synthesis (four 19.2 s stereo stems, peaks ≤ 1); Instant DSP split reconstruction (maximum stem-sum error 2.26e-8); and FX rack construction (ten effects, 50% low-pass = 2,191 Hz, 50% Bass Boost = +9.0 dB).

## Known issues and limitations

1. **Live audible playback was not confirmed in the automated preview.** The automated WebKit view kept `AudioContext.state === "suspended"` even after `resume()` resolved, and a plain `<audio>` element did not advance in that session. Offline rendering, decoding, DSP, capture and storage all worked. The app shows a notice if Play leaves the context suspended. Test in a visible Safari or home-screen session.
2. **Live MediaRecorder produced no chunks in the automated preview** for the same reason. MediaRecorder starts with `audio/mp4` and reports recording state, but the foreground take needs verification. WAV export is the verified fallback.
3. **Background/lock-screen audio processing is unsupported by iOS web apps.** Web Audio is suspended when the page is backgrounded/locked. A native app shell is the path to fix it.
4. **Bluetooth adds wireless latency** (commonly ~120–250 ms). Pad triggering is quantized, but tight feel needs wired/phone audio. This is platform/hardware, not an app bug.
5. **BPM detection is heuristic.** It is accurate on steady click/electronic tracks and can misread syncopated or rubato material. Tap tempo and Edit BPM are available.
6. **Instant DSP split is not AI.** It uses center extraction, band filtering, transient gating and residual "other". Bleed is expected, especially on dense stereo mixes. Use the Demucs server for clean stems.
7. **In-browser neural ONNX separation is not bundled.** Research showed it is feasible but slow and memory-heavy on an iPhone 11. The server path is provided instead.
8. **Spotify streams are not remixable.** Spotify's platform/DRM/policy is the boundary; the app keeps Spotify playback official and only processes imported owned/authorized files.
9. **Service worker was unavailable in the preview WebKit view.** Offline app-shell installation and Safari's manual Add to Home Screen still need a normal Safari check.
10. **The optional Demucs server has not been run on the user's PCs.** Its install/run scripts, caching, CORS, queue and CUDA-OOM fallback are implemented and reviewed but need a first run on Windows/Linux.

## Unfinished features / next validation

- Native iOS shell for background audio and Files sharing (roadmap M1).
- On-device neural separation via ONNX/WASM (M2).
- Real-account Spotify login/playback validation and Web Playback SDK check on Safari/home-screen.
- Demucs first-run on RTX 3060 Ti and RTX 2070 (VRAM, speed, FFmpeg formats).
- First foreground live recording take.
- Automated browser CI for [tests/index.html](../tests/index.html) and Python tests for [server/main.py](../server/main.py).
- Packaged local-server installer.

## Code map

| Path | Purpose |
| --- | --- |
| `index.html`, `css/app.css` | Installable PWA shell and responsive DJ console. |
| `js/app.js` | UI wiring, state, sessions, recording, import flow, settings, diagnostics. |
| `js/audio-engine.js` | Four-stem Web Audio graph, sample-accurate transport, loops, quantized restarts, meters, offline WAV bounce. |
| `js/effects-rack.js` | Ten-effect graph per target, shared with offline bounce. |
| `js/pitch-shifter-worklet.js` | Streaming granular key-lock pitch shifter. |
| `js/bitcrusher-worklet.js` | Bit-depth + sample-rate reduction. |
| `js/stem-separator.js` | Decode and local Instant DSP split. |
| `js/beat-detector.js` | BPM/phase detection and tap-tempo calculation. |
| `js/demo-song.js` | Original 100 BPM procedurally synthesized demo. |
| `js/library.js` | ArrayBuffer-based IndexedDB offline library. |
| `js/server-client.js` | Client for the optional local Demucs server. |
| `js/spotify.js` | Official PKCE, Web API browsing/control and Web Playback SDK layer. |
| `server/` | Optional FastAPI + Meta Demucs server, Windows/Linux setup scripts. |
| `tests/` | Browser-run test page and test runner. |
| `docs/RESEARCH.md` | Research findings, sources, architecture decisions and benchmark notes. |
| `ROADMAP.md` | Future milestones and platform boundaries. |

## How another agent should continue

1. Read [README.md](../README.md), [docs/RESEARCH.md](RESEARCH.md) and this file.
2. Run the PWA preview on an iPhone/Safari, open `/tests/` from the same origin, and run the browser tests.
3. Check the known issues list before changing audio-engine or storage code.
4. Preserve the ArrayBuffer IndexedDB format and retry/timeout guards; they work around verified WebKit suspension/abort behavior.
5. Do not route Spotify audio through the stem graph; it is DRM-protected and Spotify policy disallows altering it.
6. If adding native iOS wrappers, keep the PWA as the reference engine and avoid duplicating DSP logic until tests exist.
7. Update this status file, `ROADMAP.md` and `docs/TESTING.md` with every verified change.
