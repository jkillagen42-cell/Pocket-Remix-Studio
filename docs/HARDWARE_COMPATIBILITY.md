# Hardware & Platform Compatibility Report

Scope: **Pocket Remix Studio v2.0.0 desktop expansion, updated for v2.1.0, v2.2.0, v2.3.0, v2.4.0, v2.5.0, v2.6.0 and v2.7.0** (relative encoder modes/soft takeover; MIDI Out feedback, LED control and clock/transport sync; multi-song projects with scene chains and Project MIDI actions; native iOS shell with background audio, Files exports, native Share sheet, Now Playing and Core MIDI fallback; stem-cache management and hash-linked offline/server cleanup; Music library/cache search, filter chips and largest-first sorting; free iPhone PWA installation/offline app-shell verification and FreeMilk native iOS Builds cost/signing notes).

> Verification boundary: this report separates what was checked in automated builds/tests from what still needs hands-on checks on the named PCs, the physical Nektar Impact LX25+ and a real iPhone. **No physical LX25+ was available**, and the automated environment has no Windows 11 or Zorin desktop, no RTX 3060 Ti/RTX 2070, no audible-speaker session and **no Mac/Xcode or iPhone run of the native iOS shell**. Do not read “supported” as “tested on your exact hardware”.

## Target machines

| Target | Role | Status in v2.0.0 |
| --- | --- | --- |
| iPhone 11 (iOS 18.7 WebKit, 48 kHz) | PWA studio, touch mixing, native iOS shell (Xcode source), MIDI via Web MIDI or Core MIDI fallback over USB adapter | Existing PWA preserved. Initial v1.0 DSP/storage/export checks passed in the iPhone WebKit preview; desktop features and MIDI surface are additive. The v2.4.0 native shell (SwiftUI/WKWebView, AVAudioSession background playback, Files exports, Now Playing, Core MIDI fallback) compiles in macOS CI but was **not run on an iPhone here**. Physical LX25+ + iPhone (USB adapter/camera connection kit) was **not** tested. Safari Web MIDI availability varies by iOS/Safari version; the native shell falls back to Core MIDI when Web MIDI is insufficient. The desktop app is the guaranteed Web MIDI path. The v2.7.0 native Share sheet bridge is covered by mocked-host tests and CI compile only; presenting the iOS share sheet, temp-file writing and large-file chunk messages were **not** run on an iPhone here. |
| Windows 11 x64 — Ryzen 9 5950X, RTX 3060 Ti 8 GB, 32 GB RAM | Primary desktop target | Electron 31.7.7 shell, NSIS installer and portable exe configured. Build is produced by the Windows CI runner (windows-latest x64), **not** on the exact PC. Real-time audio, Voicemeeter routing, Web MIDI permission with the LX25+ and Demucs CUDA speed need a hands-on check on this PC. |
| Zorin OS / Ubuntu x64 — Ryzen 7 2700, RTX 2070 8 GB, 16 GB RAM | Linux desktop target | Electron 31.7.7 shell, AppImage and `.deb` configured. Build is produced by the Linux CI runner (ubuntu-latest x64), **not** on the exact PC. Audio via PipeWire/PulseAudio/ALSA, Web MIDI with the LX25+ and Demucs CUDA speed need a hands-on check on this PC. |

### Expected performance envelope

- **Stem studio:** four stereo float AudioBuffers; 3-minute song ≈ 250–300 MB plus JS/AudioWorklet overhead. 16 GB RAM is ample; 32 GB is comfortable. Desktop Electron adds roughly 150–250 MB of Chromium process overhead. RTX GPUs are not used by the four-stem mixer.
- **Instant DSP split:** CPU-bound JS, roughly 1–4 seconds for a 3–5 minute song on a desktop Ryzen class CPU (estimated; not benchmarked on the target PCs). It is heuristic, not AI.
- **Neural split (Demucs htdemucs):** requires the optional local server with Python + PyTorch CUDA + Demucs + FFmpeg. Defaults: `htdemucs`, 7 s segment, overlap 0.25, shifts 1, one job at a time — chosen to fit 8 GB VRAM. Both RTX 3060 Ti and RTX 2070 have 8 GB VRAM and are expected to work with CUDA 12.1 wheels; segment speed is not benchmarked here. The server retries with a smaller segment on CUDA OOM and then falls back to CPU. 16 GB system RAM is enough for one GPU job; 32 GB adds headroom.
- **First-run downloads:** PyTorch CUDA wheels are several GB and Demucs model weights download on first separation; both need network access and free disk space under the user-data folder and PyTorch cache.
- **Latency:** the Web Audio context requests `latencyHint: 'interactive'`; actual input-to-output latency depends on the Windows/Linux audio stack and buffer size. Voicemeeter and Bluetooth add latency. No measured loopback RTL number is claimed.

## Audio stacks

| Stack | Behavior | Verified? |
| --- | --- | --- |
| Windows 11 + WASAPI shared (default) | Electron/Chromium follows the system default playback device. **Open Sound Settings** opens `ms-settings:sound`. | Shell wiring and build: automated. Actual audio route: not run on this Mac/CI. |
| Windows + Voicemeeter / Banana / Potato | Select a Voicemeeter input as the Windows default playback (or route the electron.exe app in Voicemeeter). The app does not drive Voicemeeter parameters via its API; it is pure OS routing. | Not tested on the target PC. |
| Linux PipeWire | Chromium uses PipeWire/PulseAudio compatibility. Route the app in `pavucontrol`, `pwvucontrol`, `qpwgraph` or `helvum`. **Open Sound Settings** tries `pavucontrol`, `pwvucontrol`, GNOME Sound, then KDE. | Not run on Zorin. |
| Linux PulseAudio | Same as above; `pavucontrol` is the most direct routing tool. | Not run on Zorin. |
| Linux ALSA | Works when the desktop/Chromium uses ALSA directly. ALSA alone has no per-app mixing; PipeWire/PulseAudio is recommended for routing. | Not run on Zorin. |
| WDM-KS / WASAPI exclusive / JACK / ASIO | Not used by the app. No ASIO driver or JACK backend is bundled. | Not implemented. |
| iOS speaker / wired / Bluetooth / USB audio | Follows the iOS audio route. Bluetooth adds codec latency. The native shell uses `AVAudioSession` `.playback` with the `audio` background mode and activates the session while the transport is playing. | Initial PWA audio paths checked offline; audible Bluetooth timing not measured. Native background/lock-screen playback, interruptions and USB-C/Lightning audio routing have not been run on an iPhone here. |

There is **no fake plugin/loopback claim**: the app is a regular audio output app; recording its output into another app requires OS routing (Voicemeeter, PulseAudio monitor sources, PipeWire loopback, OBS application capture, etc.).

## MIDI controllers

| Device / mode | Expected | Verified? |
| --- | --- | --- |
| Nektar Impact LX25+ (Pad Map 1, Presets 1/4/5) | USB-MIDI class device. Pads notes 36–43; knobs/fader auto-detect from official preset CC numbers; keys in the 48–72 zone; pitch bend, CC 1 mod wheel, CC 64 footswitch. | Mapping logic unit-tested; **physical unit not tested**. Transport defaults are a community convention (CC 102–107) and may need Learn. |
| Nektar Impact LX25+ (Presets 2/3 GM Mixer, custom user presets) | Same pads/keys/wheels; knobs/fader may need preset selection or Learn. | Not tested. |
| Any USB-MIDI class controller | Use **Universal MIDI**; pads (36–43), keyboard zone (48–72), pitch bend, CC 1, CC 64 and transport CC 102–107 work; learn knobs/faders/transport as needed. | Routing logic unit-tested, no hardware tested. |
| Virtual LX25+ surface | In-app controls use the same simulated MIDI pipeline; pads, knobs, fader, keys, bend, mod, footswitch and transport work without hardware. | Browser E2E covered in CI/headless Chromium (no physical speakers/MIDI). |
| USB MIDI interfaces / hubs, class-compliant keyboards | Should appear as MIDI inputs; one input selected at a time. | Not physically tested. |
| Network MIDI (rtpMIDI, Apple Network MIDI, Windows MIDI Services virtual ports) | May appear as Web MIDI inputs if the OS exposes them; single input selection applies. | Not tested. |
| iOS Core MIDI fallback (USB/Lightning MIDI, network MIDI, class-compliant devices) | Native shell lists Core MIDI sources and destinations and feeds the same `MidiController` when Web MIDI is unavailable, rejected or empty. | Listing, hot-plug refresh, input routing and MIDI Out send are covered by Node tests and mocked-host Chromium E2E; **no physical iPhone/controller Core MIDI test was run**. |

MIDI limitations: no SysEx, MTC, MPE, NRPN, 14-bit CC pairs, MIDI clock input/follow, MIDI Out mirroring of played notes/pads, motorized faders or configurable relative sensitivity. Web MIDI requires a secure context; the desktop app serves the UI over the `prs://` secure scheme and grants MIDI permission in its session handler. In the native iOS shell, Web MIDI inside `WKWebView` depends on WebKit/the local `prs://` scheme; Core MIDI is the native fallback. Project/scene MIDI actions are button-style mappings; switching songs that need real Offline Library/server audio requires that audio to be present locally or on the configured server, and no physical LX25+ was available to validate the new actions or the iOS Core MIDI bridge.

## Packaging and installation

| Artifact | Target | Notes |
| --- | --- | --- |
| `Pocket-Remix-Studio-Setup-<version>-x64.exe` | Windows 11 x64 | NSIS installer, per-user by default, chooses install directory, creates Start Menu and desktop shortcuts. Not code-signed: Windows SmartScreen may warn about an unknown publisher. |
| `Pocket-Remix-Studio-Portable-<version>-x64.exe` | Windows 11 x64 | Single-file portable build; extracts/runs without installation. User data still lives under `%APPDATA%`. Not code-signed. |
| `Pocket-Remix-Studio-<version>-x86_64.AppImage` | Linux x64 (Zorin/Ubuntu) | `chmod +x` then run. Needs FUSE 2 on some distros or `--appimage-extract-and-run`. |
| `Pocket-Remix-Studio-<version>-amd64.deb` | Debian/Ubuntu/Zorin x64 | Install with `sudo apt install ./Pocket-Remix-Studio-<version>-amd64.deb` (or `sudo dpkg -i` + `sudo apt -f install`). |
| Existing PWA | iPhone 11 | Install from the free GitHub Pages HTTPS link <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> → Safari → Add to Home Screen. Service worker caches the new MIDI/desktop/iOS-bridge modules too. Live HTTPS checked 2026-12-18: title page and Launch Studio demo load with no sign-in or other host; manifest, real 192/512/180 icons and all 24 app-shell entries return 200; service-worker activation needs a Safari check. |
| Native iOS shell source (`ios/PocketRemixStudio.xcodeproj`) | iPhone (iOS 16.0+ target family) | Build in Xcode 15+; set an Apple development team for a device. Serves the bundled PWA from `prs://app/index.html`; no duplicated web files. Documents/Exports contains Files-shared takes and exports; Sessions can also open the native Share sheet for takes, WAV bounces and `.prs.json` project files. **No IPA/TestFlight/App Store package is produced**; no AppIcon image set is bundled yet. |

The desktop packages include the static studio files, Electron shell and the optional `server/` scripts. They do **not** include Python, FFmpeg, PyTorch, Demucs or model weights. The built-in installer writes the server workspace to the Electron user-data directory and streams its log in the app; no terminal is required after Python 3.10–3.12 is installed.

## Verification matrix

| Check | Automated / previous evidence | Still needs hands-on |
| --- | --- | --- |
| MIDI profile/routing unit tests (Node) | `npm run test:midi` in CI | — |
| Relative encoder modes + soft takeover | Node unit tests for decoding/accumulation/pickup and Chromium E2E through the mock hardware path (knob + fader) | Real endless-encoder convention/direction on your controller, physical pickup feel and edge behavior after long sessions |
| MIDI Out feedback, LED conventions, clock/transport and panic cleanup | Node byte/format/clock/feedback tests and Chromium E2E against a fake MIDI output + simulated output log | Physical controller LED behaviour (pad notes 36–43, knob CC echo, transport CC 106), hardware clock jitter, external gear sync and real panic recovery |
| Multi-song projects + scene chains (UI/MIDI switching, `.prs.json` v3) | Node tests for the Project action group; Chromium E2E for scene capture/launch, song switching via MIDI and UI rows, `stemCache` preservation, v3 export/import and reload persistence on demo-track references | Switching songs whose audio is in the real Offline Library or on the local server, missing-audio recovery, and physical LX25+ buttons/LEDs mapped to Project actions |
| Browser DSP + launch + MIDI simulation + mapping editor + undo/redo | `npm run test:e2e` in CI (headless Chromium) | Audible output on real speakers; Safari/WebKit real MIDI permissions |
| Local server API (health, library, traversal, CORS, missing-Demucs errors) | `pytest tests/server` in CI | Real Demucs CUDA job on RTX 3060 Ti and RTX 2070 |
| Stem cache management & cleanup (offline audio + server stems) | Node hash/reference/merge helper tests, seeded Python `/api/cache` list/delete/clear tests and Chromium E2E with a mocked server cache/offline metadata | Populating and deleting a real Demucs cache on the RTX 3060 Ti / RTX 2070 PCs, reloading an offline track after its cache was deleted, and storage-pressure behavior on the iPhone |
| Music library & cache search, filter chips and largest-first sort | Node pure-helper tests and Chromium E2E with a mocked server library/cache and seeded offline metadata | Real iPhone keyboard/VoiceOver text entry, large real folders/hash searches on the target Windows/Linux PCs, and touch scrolling through long filtered lists |
| Windows NSIS + portable build | CI windows-latest (build + artifact upload passed in v2.0.0 CI) | Launch on the 5950X/3060 Ti PC, SmartScreen behavior, Voicemeeter routing, voice/audio output, LX25+ |
| Linux AppImage + deb build | CI ubuntu-latest (build + artifact upload passed in v2.0.0 CI) | Launch on Zorin 2700/2070, FUSE/AppImage, PipeWire/PulseAudio routing, LX25+ |
| Electron shell boot, `prs://` protocol, preload/IPC bridge | Linux CI Electron smoke test under Xvfb (`PRS_SMOKE=1`) requires the renderer/MIDI globals, calls `getInfo`/`getServerStatus`, fetches `sw.js` and CSS over `prs://` | Unpacked Windows Electron launch, real audio device initialization and packaged (asar) smoke run on target PCs |
| Electron Web MIDI permission path | Code review + desktop E2E of UI (browser mode) | Plug LX25+ into the packaged desktop app and confirm it appears and plays |
| One-click server install/start/stop | Code review; scripts reviewed | First-run PyTorch install, start on both PCs, Python/FFmpeg prerequisite errors |
| Browser E2E: project export/import round-trip, multi-song/scene-chain switching, reload persistence, mock Web MIDI pad/note, disconnect panic, reconnect, CC 120 | `npm run test:e2e` in CI (headless Chromium) | Actual `.prs.json` file picker/download, non-demo song switching (Offline Library/server audio), pending different-track import and physical device hot-plug |
| iPhone 11 PWA regression | Initial v1.0 checks; E2E tests the same modules in Chromium | Safari regression after new UI (6-tab bar, MIDI view, project files) |
| Native iOS shell SwiftUI/WKWebView build | `ios-shell-build` on `macos-latest` compiles the target for the iOS Simulator with signing disabled | Run in Xcode/a simulator; set a development team; install on the iPhone 11 |
| Native iOS Share sheet (WAV takes/bounces and `.prs.json`) | Node `iosCanShare`/`iosShareBlob` payload tests, Chromium E2E mocked-host Share payload checks and CI Swift compile | Real `UIActivityViewController` share sheet, temp-file writing, large-file chunk delivery, iPad popover anchoring, share cancel/completion, and a live MediaRecorder take share on an iPhone |
| Installable PWA + offline mode (free iPhone 11 route) | Node manifest/real-PNG-icon/APP_SHELL/module-graph tests, Chromium E2E (active service worker cache, offline reload and 19.2 s demo launch with the network disabled) and free GitHub Pages hosting at <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> (public repository `jkillagen42-cell/pocket-remix-studio-app`, created and seeded with the connected GitHub integration; `.github/workflows/pages.yml` deploys it on every push to `main`; live HTTPS checked 2026-12-18: title page and Launch Studio demo with no sign-in or other host, `standalone` manifest, real 192/512/180 icons and all 24 app-shell entries return 200, while service-worker activation needs a Safari check) | Safari Share → Add to Home Screen, standalone Home Screen launch and iOS storage persistence on a physical iPhone 11 |
| iOS bridge behaviour (background audio hooks, Now Playing payload, remote Play/Pause/seek, Core MIDI fallback, Files filename hint) | Node bridge tests and Chromium E2E with a mocked `window.prsNative`/`window.prsNativeMidi` | Real AVAudioSession background/lock-screen playback, actionable Lock Screen controls, WKDownload saving to Files, native JS dialogs, Core MIDI with hardware, local-network permission |
| Documented native-shell manual checklist | Written in `ios/README.md` and `docs/TESTING.md` | Complete all steps on a Mac + iPhone 11 + physical LX25+ |

## Known platform limits (not faked)

- iOS web apps suspend Web Audio in the background/lock screen; desktop Electron keeps audio alive when backgrounded (background throttling disabled). The v2.4.0 native iOS shell uses `AVAudioSession` `.playback` + the `audio` background mode to lift this, but WebKit may still throttle JavaScript timers and the behaviour still needs on-device validation.
- The native iOS shell is a source target: no Mac/Xcode/iPhone run, code signing, provisioning, IPA/TestFlight or App Store metadata is included here. Its `prs://` page is a custom WebKit origin; Web MIDI/AudioWorklet secure-context behaviour varies and the PWA has fallbacks (Core MIDI covers MIDI). The native Share sheet is shell-only: in the PWA and desktop, Sessions keeps the download/export buttons and downloads files as before.
- The installable PWA is hosted free on GitHub Pages at <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> and needs no paid hosting, sign-in, Apple Developer Program membership, Mac, subscription, cloud processing or paid API. Live HTTPS checked 2026-12-18: the page loads with no sign-in or other host, Launch Studio runs the Neon Nights demo, and the manifest, real 192/512/180 PNG icons and all 24 app-shell entries return 200; the inspecting browser had no Service Worker API, so service-worker activation still needs Safari. The optional native iOS shell (in `ios/`) needs Apple code signing for a device install (the $99/year Apple Developer Program for TestFlight/App Store/OTA, with fee waivers for eligible nonprofits/education/government; a free Personal Team via Xcode needs a Mac and expires every 7 days). See `docs/INSTALL_IPHONE.md` and `docs/PUBLIC_HOSTING.md`.
- iPhone PWA cannot start a local Python/Demucs server; the desktop app can.
- DRM streams (Spotify/Apple Music) remain playback-only; no MIDI routing of DRM audio into the remix engine.
- The app is x64-only in the provided build scripts. ARM builds would need separate targets and were not produced.
- Unsigned binaries: no code-signing certificate or notarization is configured; Windows may show SmartScreen and Linux may show no signature.
