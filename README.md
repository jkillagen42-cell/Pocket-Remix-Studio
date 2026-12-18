# Pocket Remix Studio

A touch-first stem remixing studio for iPhone 11, built as an installable Progressive Web App. It is a real four-stem Web Audio instrument, not a mock: every fader, loop, cue, effect, meter, recording and export is wired to live audio.

No paid APIs, accounts, subscriptions or mandatory cloud processing. The demo song, stem split, mixing, effects, recording and WAV bounce work on-device.

## Install on iPhone 11

1. Open the app's preview URL in **Safari** on the iPhone. In FreeMilk, tap the globe (in-app browser) and open the page in Safari from the share menu so Add to Home Screen is available. If you publish the PWA preview, open that public HTTPS URL in Safari.
2. Tap **Share → Add to Home Screen → Add**.
3. Launch **Pocket Remix** from the Home Screen. Tap **Launch Studio** once; iOS requires this gesture to unlock Web Audio.
4. The original synthesized demo track **Neon Nights (100 BPM)** loads automatically. Press **Play**, or import your own audio from **Music**.

Portrait and landscape both work. Rotate the phone with rotation lock off; the layout switches to a compact two-column console in landscape.

> The preview must be opened over **HTTPS** (or localhost) for AudioWorklet, the pitch shifter and the service worker. A plain `http://192.168.x.x` address is not a secure context on iOS, so key lock and offline caching fall back or fail.

## What works

- **Four-stem mixing console**: Vocals, Drums, Bass and Other with large touch faders, mute, solo, post-fader animated meters, interactive waveform, play/pause/seek/restart, master fader and master meter.
- **Independent key lock**: native playback rate controls tempo; an AudioWorklet granular pitch shifter compensates pitch so the Pitch slider works in semitones without changing BPM. If AudioWorklet cannot load, the UI falls back to turntable-linked tempo/pitch and says so.
- **BPM and beat grid**: automatic BPM/phase detection on import, plus Tap and Edit (Advanced mode). All performance actions use the grid.
- **Looping and performance pads**: 1/4, 1/2, 1, 2, 4, 8 and 16-beat loops, custom loop regions, beat repeat, stutter, drum rolls, reverse, vinyl brake, vocal isolation, instrumental mode, 8 hot cues and 8 sample pads. Loops and cues are quantized to the next beat/grid boundary.
- **Ten effects per target**: reverb, echo, delay, low-pass, high-pass, distortion, bass boost, flanger, bitcrusher and vinyl. Every effect can target the whole mix or one individual stem; each target has its own rack. Filter/bitcrusher/bass values show real units.
- **Presets**: factory FX presets plus saved favorite presets stored on-device.
- **Beginner / Advanced modes**: beginner hides fine controls (loop In/Out/Select, BPM Edit, master EQ, pad editor); advanced exposes everything.
- **Live recording**: captures the master output while you perform, including pad hits and fader moves, using the browser's MediaRecorder. The take appears in Sessions with an audio player and download button.
- **WAV export**: renders the current mix offline with current faders, mute/solo, master EQ, safety compression and all FX racks. An active loop is bounced for 4 repeats. The result appears in Sessions for download.
- **Remix sessions**: save/reload mixer state, FX racks, tempo, pitch, BPM grid, active loop, hot cues, pad layout, mode and track reference.
- **Offline Library**: imported source audio is copied to IndexedDB so saved sessions can reload after a restart. Stems are recomputed locally (Instant) or re-fetched from the local server cache (Neural).
- **Local Demucs server (optional)**: neural four-stem separation with Meta's open-source `htdemucs` on your Windows/Linux PC, RTX 3060 Ti or RTX 2070. Queue upcoming files; the server caches by content hash so re-import is instant.
- **Spotify (official playback only)**: PKCE login with your own free Client ID, playlist/liked/search browsing, official playback control, device selection and optional in-browser Web Playback SDK. Spotify audio is **not** remixed.

## Remixing music

### Local files
**Music → Choose Audio Files**. Pick MP3, WAV, FLAC, AAC or M4A files you own or are authorized to remix. Safari decides actual decode support; the app reports capability in Music.

- **Instant split**: local DSP heuristics (center/band/transient + residual). Fast and offline; not AI. Expect bleed between stems.
- **Neural split**: requires the optional local server below; uses Meta Demucs `htdemucs`. Higher quality, especially for vocals/drums/bass.

Multiple files: the first file is loaded; additional files are saved to the Offline Library, and in Neural mode they are queued and pre-processed on your PC in the background. The AI Queue panel shows progress.

### Local network library
Run the server against a folder of music (`PRS_MUSIC_DIR`). **Music → Server Music Library** lists files, streams them directly over your network, loads them, or queues them for AI preprocessing.

## Optional local Demucs server

See [server/README.md](server/README.md). In short:

- Windows: open PowerShell in `server` and run `powershell -ExecutionPolicy Bypass -File .\install_windows.ps1`, install FFmpeg (`winget install Gyan.FFmpeg`), then run `powershell -ExecutionPolicy Bypass -File .\run_windows.ps1`.
- Linux: run `server/install_linux.sh`, install `ffmpeg`, then run `server/run_linux.sh`.
- One job at a time. Defaults: `htdemucs`, segment 7 s, overlap 0.25, shifts 1, GPU if CUDA is available. This is sized to fit 8 GB VRAM. On CUDA OOM it automatically retries with a smaller segment, then CPU.

Because the PWA is HTTPS, a plain `http://pc-ip:8000` server URL is mixed content and Safari blocks it. Use a valid HTTPS route to your PC, for example:

```bash
# On the PC, Tailscale installed and signed in
tailscale serve --bg 8000
# then use the printed https://<machine>.<tailnet>.ts.net URL in Music → Local server
```

Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:8000`) also works. If you open the PWA directly from the PC's own server, that server must serve HTTPS with a trusted certificate.

## Spotify setup

Spotify's DRM does not expose raw audio to web apps, and its Developer Policy prohibits altering Spotify content. Pocket Remix Studio therefore keeps Spotify as **playback/browsing only** and never sends Spotify audio through the stem engine.

To enable it:

1. Create a free app at <https://developer.spotify.com/dashboard>.
2. Add the exact Redirect URI shown in **Spotify → Connect Spotify** (usually `https://your-app-url/…/index.html` or the folder URL).
3. Paste the Client ID in the app and tap **Connect with Spotify**.
4. Spotify Premium is required for in-browser playback and playback control; browsing works without Premium, subject to Spotify's own rules.
5. Tap **Use This Browser** for the official Web Playback SDK player, or select another device from the Playback Device list. On iPhone, the SDK may require a tap on Play after transfer (Spotify's documented iOS limitation).
6. If the SDK is blocked by the web view or network, leave the device selector on **Active Spotify device** and control the Spotify app remotely.

No client secret is stored. OAuth uses Authorization Code + PKCE in the browser.

## Feature status

| Area | Status | Notes |
| --- | --- | --- |
| Four-stem Web Audio engine, faders, mute/solo, meters, waveform, transport | Working | Verified in the iPhone 11 WebKit preview for graph setup, demo load, track load, controls and offline render. In the automated preview session WebKit kept `AudioContext` suspended, so audible real-time playback needs a normal visible Safari/home-screen session; Play warns if this happens. |
| Independent tempo/pitch key lock | Working where AudioWorklet loads | Verified that the AudioWorklet pitch-shifter loads (`keyLock: true`) and that tempo 110% / pitch +2 semitones reach the engine while BPM reads 110. |
| Loops, custom regions, hot cues, sample pads, hold FX | Working | Verified loop activation/clear (1-beat loop = 0.6 s at 100 BPM), active-pad lighting, sample capture (28,800 frames at 48 kHz = one beat), and hold-loop start/exit scheduling. |
| Ten FX per target, master 3-band EQ, limiter, undo/reset | Working | Verified per-target reverb (Vocals 40%), factory preset "Dub Chamber" and Undo restore. Offline WAV bounce uses amplitude-quantizing fallback for the bitcrusher; live playback uses bit + downsample. |
| Live recording | Implemented; needs a visible foreground take check | MediaRecorder starts with `audio/mp4` on the iPhone and reports recording state. In the automated preview session the suspended AudioContext produced no chunks, so a foreground take must be checked; WAV export is the verified fallback. |
| Offline WAV export | Verified | Real OfflineAudioContext bounce on iPhone WebKit: 19.2 s stereo WAV (3,686,444 bytes) in roughly 1–2 s; exported through the UI to Sessions with Download. |
| Sessions + Offline Library | Verified | Saved/reloaded session state; imported a WAV, split it into four stems, stored the source in IndexedDB, and reloaded it from the Offline Library in 308 ms. |
| Instant DSP stem split | Working, heuristic | Verified end-to-end on an imported WAV (48 kHz, 19.2 s). Center/band/transient heuristics are not AI; expect bleed. |
| Neural Demucs server (htdemucs) | Implemented, requires your PC | Needs Python + PyTorch CUDA + Demucs + FFmpeg on the PC. Not executed on your PCs here. |
| Spotify PKCE browse/control | Implemented, requires your Client ID | UI, redirect URI, empty-ID validation and error handling verified. Real login, library browsing and playback need your Spotify app/Premium and were not signed in during automated testing. |
| Spotify Web Playback SDK in browser | Implemented as optional | Depends on Spotify Premium, browser support and Spotify policy; fall back to remote control if unavailable. |
| BPM / beat-grid detector | Heuristic, verified on clicks | Synthetic click tracks: 89.8 for 90 BPM, 100.1–100.2 for 100, 127.8 for 128, 139.8 for 140; offsets within ~40 ms. The syncopated demo's exported mix was read as 133.6 instead of 100, so Tap/Edit BPM is provided and the demo uses the exact 100 BPM grid. |
| Automated browser test page | Verified | `tests/` ran on the iPhone WebKit preview: 5 of 5 tests passed, including stem-sum error 2.26e-8, ten FX racks, and 100/128 BPM click detection. |
| In-browser neural separation | Not bundled | Feasible via ONNX/WASM but heavy for iPhone 11 (see docs/RESEARCH.md). Use the server instead. |
| Remixing Spotify/Apple Music/DRM streams | Unsupported | DRM/policy. Import files you own or are authorized to remix. |
| Background/lock-screen audio processing | Unsupported on iOS web apps | iOS suspends Web Audio when locked/backgrounded; plain media playback can continue but live stem remixing does not. Bluetooth adds latency. |

## iPhone 11 notes

- Built for a 390 × 844 pt viewport and 896 × 414 landscape; all controls are touch-sized, with safe-area padding for the notch/home indicator.
- Four stereo float AudioBuffers at 44.1/48 kHz use roughly 250–300 MB for a 3-minute song, plus reversed copies if you toggle Reverse. Very long songs (10+ minutes) can stress Safari's memory; splitting / looping a shorter section is safer.
- The demo track and Instant split work offline after first load (service worker caches the app shell).
- Bluetooth headphones work through the system audio route but add roughly 120–250 ms of wireless latency. Pad triggering is quantized to the beat grid, so it stays musical; use wired headphones for the tightest feel.
- On iOS, locking the screen or switching apps suspends Web Audio; playback resumes when you return and tap. Plain HTML audio can continue in the background, but live stem processing cannot.

## Development

Static PWA, no build step, no dependencies:

```
index.html
css/app.css
js/app.js                 UI + orchestration
js/audio-engine.js         transport, graph, meters, offline bounce
js/effects-rack.js         10-effect rack, shared with bounce
js/pitch-shifter-worklet.js key-lock pitch shifter
js/bitcrusher-worklet.js   bitcrusher
js/stem-separator.js       decode + instant DSP split
js/beat-detector.js        BPM + phase detection
js/demo-song.js            original procedurally synthesized demo
js/library.js              IndexedDB offline library
js/server-client.js        local Demucs server client
js/spotify.js              official Spotify PKCE/Web API/SDK
server/main.py             optional FastAPI + Demucs server
server/README.md           local server setup, API and troubleshooting
docs/RESEARCH.md             technical research, sources and trade-offs
docs/PROJECT_STATUS.md       verified progress, known issues, unfinished checks, code map
docs/TESTING.md              browser tests, manual iPhone checklist and server checks
ROADMAP.md                    next milestones and platform boundaries
tests/index.html              browser-run automated tests (open /tests/ on the same origin)
tests/run-tests.js            helper, BPM, demo, instant-split and FX-rack checks
```

Serve the folder over HTTPS, or run `python -m http.server` locally for desktop inspection. The service worker is registered only on HTTPS/localhost. Open `/tests/` from the same origin to run the browser tests.

For verified progress and continuation notes, read [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md). For the test protocol and measured results, see [docs/TESTING.md](docs/TESTING.md). For deeper technical findings and sources, see [docs/RESEARCH.md](docs/RESEARCH.md). Future work is in [ROADMAP.md](ROADMAP.md).
