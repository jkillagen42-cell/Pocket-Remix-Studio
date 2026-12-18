# Pocket Remix Studio — Roadmap

Current release: **v2.7.0 — native iOS Share sheet for takes and exports, free installable PWA/offline verification, and standalone free GitHub Pages hosting**. The original v1.0 iPhone PWA scope remains implemented. See [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md), [docs/MIDI_GUIDE.md](docs/MIDI_GUIDE.md), [docs/INSTALL_IPHONE.md](docs/INSTALL_IPHONE.md), [docs/PUBLIC_HOSTING.md](docs/PUBLIC_HOSTING.md) and [docs/HARDWARE_COMPATIBILITY.md](docs/HARDWARE_COMPATIBILITY.md).

This roadmap covers work that builds naturally on the shipped app. Bugs, failed checks and unverified hardware live in [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).

## Shipped after v2.0.0

- **v2.1.0** — per-profile relative/endless encoder modes and soft takeover for absolute knobs/faders.
- **v2.2.0** — MIDI Out feedback/LED conventions, optional MIDI clock/transport out and panic-safe output cleanup.
- **v2.3.0** — named multi-song live projects, per-song scene chains, UI + Project MIDI mappings, `.prs.json` v3 with `stemCache` references and backward-compatible v2 import.
- **v2.4.0** — native SwiftUI/WKWebView iOS shell: AVAudioSession background audio, WKDownload Files exports, Now Playing/Lock Screen controls, interruption handling and native Core MIDI fallback; macOS CI simulator compile.
- **v2.5.0** — Music → Stem cache panel with offline audio/server stem/total sizes, hash- and prefix-linked per-song rows, saved-session/project/loaded-track reference warnings, per-row Delete and Clear all cached stems; server `GET/DELETE /api/cache` and `DELETE /api/cache/{id}` plus `hash`/`hash_prefix` hints; session/project `stemCache` links stay intact after cleanup.
- **v2.6.0** — search fields above the Offline Library, Server Music Library and Stem cache rows (song name, filename/path, hash prefix), Stem cache filter chips for All / Offline only / Server only / Both / Referenced, and a Largest first sort toggle, with view-only `N of M` counts and empty states.
- **v2.7.0** — native iOS Share sheet through the shell bridge for live WAV takes, WAV bounces and `.prs.json` project files from Sessions: `iosCanShare()`/`iosShareBlob()` send chunked base64 payloads to Swift, which reassembles a temp file and presents `UIActivityViewController`; PWA/desktop keep **Download audio file** / **Export Project** and the existing download path. Also verified the free installable PWA/offline route (standalone manifest and real icons, complete service-worker app shell/module graph, offline reload and demo launch) and moved free hosting to standalone GitHub Pages: the PWA is published from the separate public repository `jkillagen42-cell/pocket-remix-studio-app` at <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> — the repository was created and seeded with the connected GitHub integration, its `.github/workflows/pages.yml` deploys on every push, and the live HTTPS site was checked on 2026-12-18 (title page and Launch Studio demo with no sign-in or other host, `standalone` manifest, real 192/512/180 icons and all 25 app-shell entries 200; service-worker activation still needs a Safari check). This development repository stays private. Steps, hosting details (including the optional `PUBLIC_PAGES_TOKEN` sync workflow `publish-public-pwa.yml` + `scripts/sync-public-pwa.mjs`) and the optional native iOS shell's FreeMilk iOS Builds cost/signing findings are in [docs/INSTALL_IPHONE.md](docs/INSTALL_IPHONE.md) and [docs/PUBLIC_HOSTING.md](docs/PUBLIC_HOSTING.md).

## Shipped in v2.0.0

- Electron desktop shell for Windows 11 x64 (NSIS installer + portable exe) and Linux x64 (AppImage + deb, Zorin/Ubuntu compatible).
- Secure local app protocol, Web MIDI session permissions, background audio and one-click local neural server install/start/stop with live log.
- Nektar Impact LX25+ profiles, Preset 1/4/5 auto-detection, 29-control visual mapping editor, MIDI Learn, four profiles, Program Change switching, channel filter, input monitor, stuck-note guard/panic, virtual LX25+ surface and chromatic sampler.
- Redo history, grouped continuous MIDI undo, portable `.prs.json` project export/import (audio not embedded).
- Node unit tests, headless Chromium E2E, Python server API tests, CI build workflows and versioned GitHub Releases.

## Next — hardware validation and polish

- **Physical Nektar Impact LX25+ verification** on Windows, Linux and (where Web MIDI exists) iPhone/iPad with a USB adapter. Confirm Pad Map 1, Presets 1/4/5 auto-detection, transport CC behavior and footswitch polarity; adjust defaults or firmware notes if needed.
- **First-run desktop check on the target PCs**: Ryzen 9 5950X / RTX 3060 Ti / 32 GB Windows 11 with Voicemeeter, and Ryzen 7 2700 / RTX 2070 / 16 GB Zorin with PipeWire/PulseAudio; audible latency, AppImage FUSE, `.deb` dependencies and one-click server install.
- **Code signing**: Windows Authenticode certificate for installer/portable, optional Linux repository/signature. Remove SmartScreen warnings.
- **Relative encoder support and soft takeover** for the LX25+ knobs, 14-bit CC pairs, chooseable input channel per profile and MIDI Out feedback/LED control.
- **ARM64 builds** for Linux (and Windows on ARM) if needed; current build scripts target x64.

## M1 — Native iOS companion shell (remaining)

Goal: finish and validate the native shell without changing the stem engine. The v2.4.0 shell already wraps the PWA with AVAudioSession background playback, Files exports, Now Playing/Lock Screen controls, interruption handling and Core MIDI fallback; remaining work is device validation and distribution polish.

- Validate the v2.4.0 shell on macOS/Xcode, an iPhone Simulator and a physical iPhone 11: lock-screen/background playback, Now Playing/remote commands, Files app exports, interruptions/Siri and Core MIDI with the LX25+ over a USB adapter (see `ios/README.md`).
- Add an optional iOS Live Activity for the active remix session alongside the shipped Now Playing integration.
- Add a signing/TestFlight/App Store workflow and a 1024 px marketing icon; current target is source-only and has no AppIcon image set yet.

## M2 — On-device neural stems

Goal: real AI stem separation with no PC when the phone is capable enough.

- Integrate an ONNX Runtime Web / WASM backend with a small HT-Demucs export, downloaded on demand and cached.
- Start with vocals-only separation (smallest model), then expand to drums/bass/other.
- Add a model manager with download size, storage use, RAM estimate and network requirement.
- Detect Safari memory pressure and offer loop/region-only processing for long songs.
- Keep the existing Instant DSP split as the fast fallback and retain the local Demucs server for 8 GB GPUs.

## M3 — Performance and musical control

- Add downbeat, key and phrase detection alongside BPM; allow manual grid offset nudging.
- Add tempo/key lock indicator per stem and automatic beat-matched scene changes.
- Add more pad actions: roll rate ramps, quantized scene launch, loop crossfades, stutter pitch sweeps.
- Add four-deck mode with per-deck stem routing and crossfader.
- Add MIDI clock/transport sync, MIDI Out mirroring and controller LED feedback.

## M4 — Library, projects and sharing

- Add automatic audio recovery for `.prs.json` stem-cache hints (locate/migrate Offline Library files by hash/name) so other-device songs reload without manual re-import.
- Add optional local-network library browsing over WebDAV/SMB through the companion server.
- Add batch AI preprocessing with progress across multiple songs and resumable jobs.

## M5 — Verification and contributor workflow

- Add a repeatable real-device checklist for iPhone 11 audio latency, lock-screen behavior and Bluetooth.
- Add desktop automation smoke tests that launch the packaged Electron app on Windows/Linux CI.
- Add a release-signing path and SHA-256 checksums alongside GitHub Release assets.
- Measure Demucs speed/VRAM on the RTX 3060 Ti and RTX 2070 and record results in the compatibility report.
- Add a local server packaging path (PyInstaller or bundled runtime) without bundling model weights.

## Platform limits we are not planning to fake

- Spotify, Apple Music and other DRM streams cannot be exposed as raw audio for stem processing; keep them as official playback/control integrations.
- iOS web apps cannot process audio while the screen is locked or run a local Python server; the native shell is the path for background processing.
- True independent stem remixing from Spotify streams is outside Spotify's Developer Policy unless Spotify changes its platform.
- Voicemeeter/PipeWire routing is OS-level; the app will not pretend to bundle an ASIO or virtual audio driver.
