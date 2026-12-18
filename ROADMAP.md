# Pocket Remix Studio — Roadmap

Current release: **v1.0 — initial requested scope implemented**. See [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) for what is verified and what still needs hardware validation.

This roadmap covers work that builds naturally on the shipped app. It is not a list of known bugs; bugs and unfinished checks live in the project status document.

## M1 — Native iOS companion shell

Goal: remove browser/PWA limits without changing the stem engine.

- Wrap the existing static PWA in a small SwiftUI/WKWebView app with an `AVAudioSession` configured for playback and background audio.
- Add a native Share/Export bridge so WAV bounces and live takes can be saved to Files or shared to other audio apps.
- Keep the same local-first data model and import path; no cloud account required.
- Investigate `WKWebView` audio interruption handling and restore the `AudioContext` after calls/Siri.
- Add an optional iOS Live Activity / Now Playing integration for the active remix session.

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
- Add MIDI over USB/Bluetooth where Safari supports Web MIDI, plus a native bridge later if needed.
- Add more pad actions: roll rate ramps, quantized scene launch, loop crossfades, stutter pitch sweeps.
- Add four-deck mode with per-deck stem routing and crossfader.

## M4 — Library, projects and sharing

- Add named projects that contain multiple songs, cue banks and scene chains.
- Add session export/import as a portable file (without embedding copyrighted audio).
- Add stem-cache management per song and a quick "free up space" action.
- Add optional local-network library browsing over WebDAV/SMB through the companion server.
- Add batch AI preprocessing with progress across multiple songs and resumable jobs.

## M5 — Verification and contributor workflow

- Add browser automation for the existing [tests page](tests/index.html) and run it in CI.
- Add a Python test suite for `server/main.py` (cached jobs, range streaming, CORS, error paths).
- Add a repeatable real-device checklist for iPhone 11 audio latency, lock-screen behavior and Bluetooth.
- Add a local server packaging path (PyInstaller or a signed installer) without bundling model weights.
- Add release notes and semantic version tags for each milestone.

## Platform limits we are not planning to fake

- Spotify, Apple Music and other DRM streams cannot be exposed as raw audio for stem processing; keep them as official playback/control integrations.
- iOS web apps cannot process audio while the screen is locked; a native shell is the path for background processing.
- True independent stem remixing from Spotify streams is outside Spotify's Developer Policy unless Spotify changes its platform.
