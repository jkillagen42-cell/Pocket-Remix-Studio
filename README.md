# Pocket Remix Studio

A touch-first stem remixing studio for iPhone 11, built as an installable Progressive Web App, plus a cross-platform **Windows 11 / Linux desktop workstation** with a full **Nektar Impact LX25+ MIDI** layer. It is a real four-stem Web Audio instrument, not a mock: every fader, loop, cue, effect, meter, recording and export is wired to live audio.

No paid APIs, accounts, subscriptions or mandatory cloud processing. The demo song, stem split, mixing, effects, recording and WAV bounce work on-device. The desktop app adds Web MIDI permission handling, a virtual LX25+ surface, performance profiles with MIDI Learn, portable project files, and one-click management of the optional local neural server. A native SwiftUI/WKWebView **iOS shell** adds AVAudioSession background playback, Files sharing for takes/exports, Now Playing/Lock Screen controls and a native Core MIDI fallback.

## Clone Hero performance bridge (v2.8.0 candidate)

Pocket Remix Studio 2.8.0 connects to Backstage's authenticated loopback Ghost Performer API (`ghost/v1`). Backstage identifies and prepares one Clone Hero chart; Pocket Remix loads its **real original audio files** into a dynamic mixer and shows only the channels the chart contains (lead guitar, rhythm guitar, bass, drums, vocals, keys, backing/master mix, crowd and numbered channels). A combined chart shows one **Master mix** channel; no stem is invented.

- **Performance panel**: connection, Backstage status, current song, actual channel list, routing mode, latency compensation (`-5000..5000 ms`), **Sync start**, **Pause Pocket Remix** and ±10/±50 ms nudges.
- **Manual sync only**: no Clone Hero clock API exists, so synchronization is manual. The panel says so; drift is not measured.
- **Duplicate playback guard**: **Normal Clone Hero** (default) and **Monitoring** keep the Clone Hero track paused and muted inside Pocket Remix. Only **Live Remix Performance** lets Pocket Remix play; lower Clone Hero song/instrument music volumes in Clone Hero's own settings to avoid two audible copies.
- **MIDI**: the fifth built-in profile **LX25+ Clone Hero** maps knobs 1–8 to Lead guitar, Rhythm guitar, Bass, Drums, Vocals, Keys, Master mix and Other. Existing profiles and hardware mappings are unchanged. The Responsive **dual-bank** layout is preserved: **Inst** knobs/fader control the mixer and **Mixer** knobs control the independent FX rack (`fxBankKnob1`–`8`, optional `fxBankFader`), with immediate first-CC response when soft takeover is off and a bank-switch pickup reset. The saved `Nektar-LX25-Final.json` (34 learned overrides plus keyboard zone 60–84) loads unchanged.

See [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md) for the v2.8.0 change list and [docs/TESTING.md](docs/TESTING.md) for the test commands.

## Install free on iPhone 11

**Permanent HTTPS link (GitHub Pages):** <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>

The PWA is hosted for free on GitHub Pages from the separate public repository [jkillagen42-cell/pocket-remix-studio-app](https://github.com/jkillagen42-cell/pocket-remix-studio-app). This development repository stays private; only the static PWA files (the app, manifest, service worker, icons, README and `.nojekyll`) are published there. No sign-in, FreeMilk hosting, Apple Developer account, Mac, subscription, paid API or cloud processing is needed.

1. Open the link in **Safari** on the iPhone 11.
2. Tap **Share → Add to Home Screen → Add**.
3. Launch **Pocket Remix** from the Home Screen. Tap **Launch Studio** once; iOS requires this gesture to unlock Web Audio.
4. The synthesized demo **Neon Nights (100 BPM)** loads automatically. Press **Play**, or import your own audio from **Music**.
5. After the first load the service worker caches the app: the demo, Instant split, FX, loops, recording, WAV export, Offline Library and saved sessions work offline, even with Airplane Mode on.
6. For MIDI, open the **MIDI** tab → **Enable MIDI** (where Safari exposes Web MIDI) or use the built-in virtual LX25+ surface. The optional local Demucs server runs on your own PC, not the cloud; Spotify playback is optional too.

Full install notes, the free hosting/publishing guide and verification limits are in [docs/INSTALL_IPHONE.md](docs/INSTALL_IPHONE.md) and [docs/PUBLIC_HOSTING.md](docs/PUBLIC_HOSTING.md). Live check (2026-12-18): the GitHub Pages site loads over HTTPS with no sign-in or other host, Launch Studio runs the demo, and the manifest, real icons and all 25 service-worker app-shell entries return 200; Safari Home Screen install and actual service-worker activation still need an on-device check.

Portrait and landscape both work, including the six-tab bar (Remix, MIDI, Music, Spotify, Sessions, Guide).

> The public link must be opened over **HTTPS** for AudioWorklet, the pitch shifter and the service worker. A plain `http://192.168.x.x` address is not a secure context on iOS, so key lock and offline caching fall back or fail. GitHub Pages serves the site over HTTPS automatically.

## Build the native iOS shell (macOS + Xcode)

The `ios/` folder contains a SwiftUI + `WKWebView` iPhone app that wraps this same web studio without duplicating its files. See [ios/README.md](ios/README.md) for the full checklist.

1. Open `ios/PocketRemixStudio.xcodeproj` in Xcode 15 or newer (deployment target iOS 16.0).
2. Select the **PocketRemixStudio** scheme and your iPhone or a simulator; for a device, choose your Apple development team under **Signing & Capabilities**.
3. Press **Run**, then tap **Launch Studio** once to unlock Web Audio.

The shell adds **AVAudioSession background playback**, **Files exports** under **On My iPhone → Pocket Remix → Exports**, **Now Playing / Lock Screen controls**, and a **native Core MIDI fallback** when Web MIDI is unavailable or incomplete. It has a macOS CI simulator compile check and mocked-bridge E2E tests; it has not been run on real iOS hardware here, and no IPA/TestFlight packaging is included. `xcodebuild` steps and manual device checks are in [ios/README.md](ios/README.md).

## Install on Windows 11 and Linux (desktop)

Download the artifacts from the repository’s **GitHub Release** page (the `Release` workflow publishes them when tests and builds pass):

- **Windows 11 x64:** `Pocket-Remix-Studio-Setup-<version>-x64.exe` (NSIS installer) or `Pocket-Remix-Studio-Portable-<version>-x64.exe` (portable).
- **Linux x64 (Zorin/Ubuntu compatible):** `Pocket-Remix-Studio-<version>-x86_64.AppImage` or `Pocket-Remix-Studio-<version>-amd64.deb`.
- **`SHA256SUMS.txt`:** SHA-256 of each asset above. A coordinating installer can check a downloaded asset against this file before running it.

Double-click to install or run; no terminal is needed for normal use. Builds are unsigned, so Windows SmartScreen may warn about an unknown publisher. The desktop app serves the studio through the secure local `prs://app/index.html` protocol, enables Web MIDI, and adds the MIDI view’s desktop controls. Linux AppImage may need FUSE 2 or `--appimage-extract-and-run` depending on the distribution.

The desktop packages include the optional `server/` scripts but **not** Python, FFmpeg, PyTorch or Demucs model weights. Install Python 3.10–3.12 (64-bit on Windows, with `python3-venv` on Linux) and FFmpeg separately. In **MIDI → Desktop & audio**, **Install Server Prerequisites** runs the bundled installer with live log output, and **Start Local Server** launches it on `http://127.0.0.1:8000` and waits for `/api/health`. The server workspace lives in the app’s user-data folder, not in the installed program directory.

### MIDI

Connect a Nektar **Impact LX25+** over USB (Pad Map 1; hardware Presets 1/4/5 are auto-detected) or any USB MIDI controller (**Universal MIDI** profile + Learn). Default LX25+ Studio mapping: Pads 1–4 toggle stems, Pads 5–6 trigger captured samples, Pads 7–8 toggle 4/8-beat loops; Knobs 1–4 stem volumes, Knob 5 low-pass, Knob 6 high-pass, Knob 7 effects intensity, Knob 8 loop length; Fader master volume; keys play the chromatic sampler; pitch bend shifts active keys ±2 semitones; mod wheel is effect modulation; footswitch toggles Play/Pause. Every one of the 29 logical controls is editable in the visual mapping editor with MIDI Learn, and four switchable profiles plus custom profiles are auto-saved. **No physical LX25+ was available for v2.0.0 testing** — transport CC 102–107 is a community convention and can be learned; see [docs/MIDI_GUIDE.md](docs/MIDI_GUIDE.md).

## What works

- **MIDI controller layer**: Nektar Impact LX25+ profile, Universal MIDI profile, LX25+ Studio / Live Remix / Sampler profiles, Program Change profile switching, auto-detect for official LX25+ Presets 1/4/5, input selection/reconnect, channel filter, input monitor, MIDI Learn for every control, keyboard-zone Learn, 20-second stuck-note guard, CC 120/121/123 panic and a manual Panic button. Per-profile relative/endless encoder modes (centre-64, two’s complement, sign bit) and soft takeover keep knobs/faders from jumping when physical positions differ.
- **MIDI Out feedback & sync**: choose a hardware output or the simulated (record-only) output; send pad LED notes 36–43, knob CC value echo and a transport play indicator (CC 106) with change diffing and a MIDI OUT log; optional 24-PPQN MIDI clock plus Start/Continue/SPP/Stop while playing; panic releases output notes, sends All Notes Off/All Sound Off/sustain off/pitch-bend centre and stops the clock.
- **Virtual LX25+ surface**: 6 transport buttons, 8 pads, 25 chromatic keys, 8 knobs, fader, pitch bend, mod wheel and footswitch using the same simulated MIDI path as hardware, so everything can be tested without a controller.
- **Chromatic sampler**: first captured sample pitched from C4, or a built-in three-oscillator synth; 12 voices with oldest-voice stealing, velocity, vibrato and ±2 semitone pitch bend.
- **Desktop workstation**: Windows 11 x64 installer/portable, Linux AppImage/deb, secure local protocol, Web MIDI permissions, background audio, one-click local server install/start/stop with log, OS sound-settings shortcut, detected audio outputs, fullscreen. Audio follows the OS default route (Voicemeeter on Windows, PipeWire/PulseAudio/ALSA on Linux); no ASIO/Voicemeeter API or fake loopback.
- **Native iOS shell** (`ios/`): SwiftUI/WKWebView wrapper for the PWA with AVAudioSession `.playback` background audio and interruption handling, WKDownload Files exports (named takes/exports under Documents/Exports), a native Share sheet for WAV takes, WAV bounces and `.prs.json` project files from Sessions, Now Playing metadata and Lock Screen/Control Centre Play/Pause/Toggle/Stop/seek, and a native Core MIDI fallback feeding the existing MIDI engine when Web MIDI is insufficient. Built from source in Xcode; no IPA/TestFlight packaging or device validation yet.
- **Multi-song projects & scene chains**: Sessions → Project songs & scenes keeps an ordered set of songs, each with its own track reference, mixer/FX, quantize, loop, cues, pad banks and up to 32 named scene snapshots. Switch songs and launch/reorder scenes from the UI or new Project MIDI mappings (`project.nextSong`, `project.song:0–7`, `scene.next`, `scene.launch:0–7`); the live project auto-saves on-device. Song audio stays in the Offline Library or local server.
- **Portable project files & undo/redo**: `.prs.json` v3 export/import of the multi-song project + scene chains, saved sessions, preferences and MIDI profiles/settings (audio is not embedded; `stemCache` hints travel with songs and v2 single-song files still import), Redo beside Undo, and continuous MIDI knob/fader gestures grouped into one undo step.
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
- **Installable PWA + offline app shell**: standalone manifest, real 180/192/512 PNG icons and a service-worker app shell that caches every page, script, worklet and icon. Once added to the Home Screen, the demo, Instant split, FX, loops, recording, WAV export, Offline Library and saved sessions work offline with no account, subscription or cloud processing. Hosted free at <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>; live HTTPS verified 2026-12-18 with no sign-in or other host (Launch Studio runs the demo; manifest, real icons and every app-shell entry return 200; service-worker activation still needs a Safari device check). No Apple Developer Program is needed and the optional native iOS shell stays a separate source path.
- **Stem cache management & cleanup** (Music → Stem cache): offline audio and server cached stems are listed per song by content hash, with offline/server/total sizes, reference warnings for saved sessions, live-project songs and the loaded track, per-song **Delete** and **Clear all cached stems**. Deleting never touches original files or rewrites session/project `stemCache` hash links; the server cache is cleared only when online, and queued jobs are kept.
- **Music library & cache search and filters**: search fields above the Offline Library, Server Music Library and Stem cache filter rows by song name, filename/path or hash prefix. The Stem cache panel adds **All**, **Offline only**, **Server only**, **Both** and **Referenced** filter chips plus a **Largest first** sort toggle; filters combine with the search and are view-only, leaving cache totals, deletions and saved hash links unchanged.
- **Local Demucs server (optional)**: neural four-stem separation with Meta's open-source `htdemucs` on your Windows/Linux PC, RTX 3060 Ti or RTX 2070. Queue upcoming files; the server caches by content hash so re-import is instant.
- **Live audio input (prototype)**: Music → **Live audio input engine** routes a 220 Hz test tone, an iPhone microphone/USB interface (`getUserMedia`) or a 16-bit stereo WebSocket stream from the optional PC server into the existing mixer, FX, master EQ, limiter and recording. The PC server also lists optional WASAPI loopback (PyAudioWPatch) and PulseAudio/PipeWire monitor sources; `server/bench_live.py` benchmarks live Demucs RTF/VRAM on your own PC. iPhone/Spotify/GPU limits and sources are in [docs/LIVE_INPUT_RESEARCH.md](docs/LIVE_INPUT_RESEARCH.md).
- **Backstage Ghost Performer client (ghost/v1)**: `js/ghost-client.js` is a loopback-only client for Backstage's documented Ghost Performer API (token header, `GET /ghost/v1/state`, `GET /ghost/v1/events` server-sent events, `POST /ghost/v1/clock/anchor`, `POST /ghost/v1/route/claim`, `POST /ghost/v1/midi/intent`). It is exposed on `window.pocketRemixStudio.createGhostClient` and covered by `tests/node/ghost-client.test.mjs`; it is not wired into the Pocket Remix UI or MIDI engine yet, and no Backstage source is copied. Both apps' audio-routing claims share one policy plan, not an audio device implementation.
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
| Installable PWA + offline mode | Automated in Node and headless Chromium; hosted free on GitHub Pages; Safari/iPhone Home Screen install needs a physical check | Manifest metadata, real 180/192/512 PNG icons, every service-worker `APP_SHELL` file and the full ES-module import graph are tested in Node. Chromium E2E registers the service worker, confirms its cache contains the page/styles/scripts/worklets/icons, reloads with the network disabled and launches the 19.2 s demo offline. Public HTTPS link (GitHub Pages, no sign-in): <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>; live verified 2026-12-18 (HTTPS title page and Neon Nights demo with no login or external host; manifest, real 192/512/180 icons and every app-shell entry return 200; the inspecting browser exposed no Service Worker API, so service-worker activation needs a real Safari check). No Apple Developer account/subscription/cloud is required, and real iPhone Safari install and storage still need on-device verification. |
| Stem cache management & cleanup | Automated with mocked/seeded caches; real PC cache still needs a manual check | Music → Stem cache merges offline audio and server caches by content hash (including legacy 20-char prefixes), shows sizes, warns about saved-session/project/loaded-track references and supports per-song Delete and Clear all. Server exposes `GET/DELETE /api/cache` and `DELETE /api/cache/{id}`; project/session hash links are kept. Covered by Node, Python and Chromium E2E tests without PyTorch/Demucs; live Demucs cache population/cleanup and deleting real stems on the target PCs are unverified. |
| Music library & cache search and filters | Automated with mocked/seeded libraries | Search fields filter the Offline Library, Server Music Library and Stem cache by song name, filename/path or hash prefix (case-insensitive). Stem cache chips filter All / Offline only / Server only / Both / Referenced, and **Largest first** sorts by total cache size. E2E covers live filtering, empty states, combined search + chip filters and sort toggling with mocked server data and seeded offline metadata; real iPhone keyboard/VoiceOver input and real PC server files are not hands-on tested. |
| Multi-song projects + scene chains | Automated on demo references; real-file switching needs a manual check | Project songs & scenes UI plus Project MIDI actions are covered by Node tests and Chromium E2E: scene capture/launch, two-song switching, `.prs.json` v3 round-trip with `stemCache` hints and reload persistence. Switching songs whose audio is in the Offline Library or on the local server is not E2E-tested, and no physical LX25+ was available. |
| Instant DSP stem split | Working, heuristic | Verified end-to-end on an imported WAV (48 kHz, 19.2 s). Center/band/transient heuristics are not AI; expect bleed. |
| Neural Demucs server (htdemucs) | Implemented, requires your PC | Needs Python + PyTorch CUDA + Demucs + FFmpeg on the PC. Not executed on your PCs here. |
| Spotify PKCE browse/control | Implemented, requires your Client ID | UI, redirect URI, empty-ID validation and error handling verified. Real login, library browsing and playback need your Spotify app/Premium and were not signed in during automated testing. |
| Spotify Web Playback SDK in browser | Implemented as optional | Depends on Spotify Premium, browser support and Spotify policy; fall back to remote control if unavailable. |
| BPM / beat-grid detector | Heuristic, verified on clicks | Synthetic click tracks: 89.8 for 90 BPM, 100.1–100.2 for 100, 127.8 for 128, 139.8 for 140; offsets within ~40 ms. The syncopated demo's exported mix was read as 133.6 instead of 100, so Tap/Edit BPM is provided and the demo uses the exact 100 BPM grid. |
| Automated browser test page | Verified (v1.0) | `tests/` ran on the iPhone WebKit preview: 5 of 5 tests passed, including stem-sum error 2.26e-8, ten FX racks, and 100/128 BPM click detection. `npm run test:e2e` runs the same suite plus desktop/MIDI, PWA/offline and mocked iOS shell/Share flows in headless Chromium in CI. |
| MIDI engine, LX25+ profiles, Learn, sampler, virtual surface | Code complete; automated tests | Node unit tests (`npm run test:midi`) and headless browser E2E in CI. No physical LX25+ hardware testing; transport CC defaults may need Learn. |
| Windows 11 / Linux desktop packages | CI build; needs hands-on run | Electron shell, NSIS/portable/AppImage/deb targets and workflows added. Not launched/auditioned on the target Ryzen PCs; unsigned builds. |
| Native iOS shell (background audio, Files, Now Playing, Core MIDI fallback) | Source complete; macOS CI simulator compile; needs iPhone/Xcode validation | SwiftUI/WKWebView app in `ios/` serves the bundled PWA from `prs://app/index.html`. AVAudioSession `.playback` + audio background mode, WKDownload Files exports, Now Playing/remote commands and Core MIDI fallback are implemented; Node/E2E use a mocked host. **Not yet run in Xcode/a simulator/on a physical iPhone here**; no IPA/TestFlight/App Store packaging; no AppIcon image set yet. |
| Native iOS Share sheet for WAV takes/bounces and `.prs.json` | Bridge complete; automated with a mocked native host; needs iPhone validation | Sessions labels the Latest take / Project file buttons **Share audio file** / **Share Project** only when `window.prsNative.shareFile` is reported, sends base64 in chunks through `shareBegin`/`shareChunk`/`shareEnd`, and Swift writes a temp file then presents `UIActivityViewController`. PWA/desktop keep **Download audio file** / **Export Project** via `downloadBlob`. Real Share sheet presentation, temp-file write, large-file chunking and live MediaRecorder take sharing remain manual checks. |
| One-click local server install/start/stop (desktop) | Code complete; needs first-run check | Copies bundled server to user data, streams install logs, starts `127.0.0.1:8000`. Python 3.10–3.12 + FFmpeg are separate prerequisites; PyTorch/Demucs download on first install. |
| Python server API tests | Automated | `pytest tests/server` covers health, library listing/streaming, traversal protection, CORS, missing-Demucs paths and stem-cache listing/delete/clear with seeded cache folders, without requiring PyTorch/Demucs. |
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
js/cache-utils.js           stem-cache hash matching, reference warnings and row merging
js/server-client.js        local Demucs server client (library, jobs, cache list/delete/clear)
js/spotify.js              official Spotify PKCE/Web API/SDK
js/midi-profiles.js        LX25+ presets, profiles, Learn, stuck-note guard
js/midi-engine.js          Web MIDI access, monitoring, dispatch, profiles
js/midi-sampler.js         chromatic Web Audio sampler/synth voices
js/desktop-bridge.js       browser/Electron bridge (window.prsDesktop)
js/ios-bridge.js           optional iOS shell bridge, Share sheet/Core MIDI shims, MIDI packet parser
ios/                        SwiftUI/WKWebView iOS shell (Xcode project, Swift, Info.plist, README)
desktop/main.js            Electron shell: prs:// protocol, MIDI permissions, server manager
desktop/preload.js         secure preload bridge
desktop/make-ico.mjs       generates the Windows ICO and Linux PNG icons
server/main.py             optional FastAPI + Demucs server
server/live_input.py       live input sources, /ws/live PCM stream, optional WASAPI/PipeWire capture
server/bench_live.py       local htdemucs chunk RTF/VRAM benchmark for live four-stem use
server/README.md           local server setup, API and troubleshooting
docs/MIDI_GUIDE.md         LX25+ mapping, profiles, Learn, panic and desktop routing
docs/HARDWARE_COMPATIBILITY.md  target-PC, audio-stack and controller compatibility report
docs/RELEASE_NOTES.md      v2.7.0 and earlier changes, verification and limits
docs/RESEARCH.md             technical research, sources and trade-offs
docs/INSTALL_IPHONE.md          free iPhone install, PWA offline verification and free Safari/GitHub Pages steps
docs/PUBLIC_HOSTING.md         GitHub Pages hosting: public repository, deploy workflow, optional auto-publish token and live verification
docs/PROJECT_STATUS.md       verified progress, known issues, unfinished checks, code map
docs/TESTING.md              browser tests, manual iPhone checklist and server checks
ROADMAP.md                    next milestones and platform boundaries
tests/index.html              browser-run automated tests (open /tests/ on the same origin)
tests/run-tests.js            helper, BPM, demo, instant-split and FX-rack checks
tests/node/midi-profiles.test.mjs  Node unit tests for MIDI routing/profiles/Learn/guard
tests/node/ios-bridge.test.mjs     Node unit tests for the iOS bridge/Share sheet/Core MIDI shim and packet parsing
tests/node/cache-utils.test.mjs    Node unit tests for cache hash/reference/merge/search/filter/sort helpers
tests/node/pwa.test.mjs            Node unit tests for manifest/icons, service-worker app shell and module cache coverage
tests/node/live-input.test.mjs    Node unit tests for live capabilities, PCM16 decoding, hello validation and jitter scheduling
tests/server/test_live_input.py  Python tests for live sources, stream plan, test tone and /ws/live hello/blocks
docs/LIVE_INPUT_RESEARCH.md    live input research: iPhone, Spotify, WASAPI/Voicemeeter, PipeWire, GPU Demucs, streaming
tests/e2e/run-e2e.mjs        headless Chromium E2E for DSP + desktop/MIDI + mocked iOS shell/Share sheet + stem-cache + PWA offline flows
tests/server/test_server.py  Python API tests for the optional local server
deploy/public-pwa/README.md   public PWA repository README (copied to the public repo)
deploy/public-pwa/.nojekyll   disables Jekyll on GitHub Pages so the files are served as they are
deploy/public-pwa/pages.yml   public GitHub Pages deploy workflow (copied to the public repo)
scripts/sync-public-pwa.mjs   copies only the allow-listed PWA files into the public publishing staging folder
.github/workflows/ci.yml     CI: unit tests, E2E, server tests, Linux/Windows builds, iOS simulator compile
.github/workflows/release.yml  test + desktop builds and versioned GitHub Release assets
.github/workflows/publish-public-pwa.yml  syncs the standalone PWA to the public GitHub Pages repository
package.json                 Electron/electron-builder/Playwright pins and build config
```

Serve the folder over HTTPS, or run `python -m http.server` locally for desktop inspection. The service worker is registered only on HTTPS/localhost. Open `/tests/` from the same origin to run the browser tests.

Node/desktop development:

```bash
npm install
npm run test:midi        # MIDI profiles, routing, Learn, stuck-note guard + iOS bridge/Core MIDI shim
npx playwright install chromium
npm run test:e2e         # browser DSP suite + desktop/MIDI + mocked iOS shell end-to-end checks
npm start                # launch the Electron desktop shell in development
npm run dist:win         # Windows NSIS installer + portable exe (run on Windows)
npm run dist:linux       # Linux AppImage + deb (run on Linux)
xcodebuild -project ios/PocketRemixStudio.xcodeproj -scheme PocketRemixStudio -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build  # iOS shell compile (macOS)
```

For verified progress and continuation notes, read [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md). For the test protocol and measured results, see [docs/TESTING.md](docs/TESTING.md). For deeper technical findings and sources, see [docs/RESEARCH.md](docs/RESEARCH.md). For MIDI mapping and desktop routing, see [docs/MIDI_GUIDE.md](docs/MIDI_GUIDE.md). Future work is in [ROADMAP.md](ROADMAP.md).
