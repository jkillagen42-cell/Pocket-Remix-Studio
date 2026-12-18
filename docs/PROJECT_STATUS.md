# Pocket Remix Studio — Project Status

Last verified build: **v2.0.0 desktop/MIDI expansion** — GitHub Actions CI passed Node MIDI unit tests, headless Chromium browser E2E (including mock Web MIDI and project round-trip), Python server API tests, Linux AppImage/deb build and Windows NSIS/portable build (with artifact upload). A Linux Xvfb Electron smoke test of the `prs://` protocol, preload bridge and IPC is part of CI for the final v2.0.0 commit; see the latest Actions run and [docs/TESTING.md](TESTING.md). The v1.0 PWA was verified in the iPhone WebKit preview (iPhone OS 18.7, AppleWebKit 605.15 / Mobile, 48 kHz AudioContext).

**v2.7.0 addition:** native iOS Share sheet for takes and exports — `js/ios-bridge.js` reports `iosCanShare()` only when the injected shell exposes `shareFile`, and `iosShareBlob()` chunks base64-encoded WAV/project data to `PRSNativeBridge.js` (`shareBegin`/`shareChunk`/`shareEnd`, with `shareCancel`); `NativeBridge.swift` reassembles the chunks, writes a sanitized temporary file, and `WebAppHost.swift` presents `UIActivityViewController` from the top view controller (iPad popover anchored). Sessions labels the Latest take and Project file buttons **Share audio file** / **Share Project** only when the native bridge reports sharing; the project file remains `.prs.json` v3. PWA/desktop keep **Download audio file** / **Export Project** and `downloadBlob`/WKDownload hints. Covered by Node bridge tests (capability checks and base64 payload round-trip) and Chromium E2E with a mocked native host (project Share payload, WAV bounce Share header/size, no download hint) plus a real non-native `.prs.json` download; **no Mac/Xcode/simulator/iPhone run here**, so real Share sheet presentation, temp-file writing, large-file chunk delivery and live-take sharing remain manual checks.

**v2.6.0 addition:** Music library and stem-cache search/filters — case-insensitive search fields above the Offline Library, Server Music Library and Stem cache list match song names, filenames/paths and hash prefixes (including legacy 20-char prefixes); Stem cache filter chips for All / Offline only / Server only / Both / Referenced combine with the search, plus a Largest first sort that orders by total offline+server bytes. Active counts show `N of M`, empty states explain no matches, and summary size cards, delete/clear actions and saved-session/project hash links are unchanged (view-only filters). Covered by Node pure-helper tests and Chromium E2E with mocked server library/cache data and seeded offline metadata; search/filter state is in-memory (resets on reload), and real iPhone keyboard/VoiceOver input and real PC server files remain manual checks.

**v2.5.0 addition:** stem-cache management and cleanup — Music → Stem cache panel with offline audio/server stem/total size cards, per-song rows merged by content hash (full SHA-256 or 20-char server prefix including legacy job-id prefixes), reference warnings naming saved sessions/live-project songs/loaded track, per-row Delete and Clear all cached stems, plus `GET /api/cache`, `DELETE /api/cache/{id}` and `DELETE /api/cache` on the server and `hash`/`hash_prefix`/`library_path` hints on job/cache responses. Covered by Node pure-helper tests, Python cache API tests (seeded cache dirs, no PyTorch/Demucs) and Chromium E2E with a mocked server cache; **no real Demucs cache was populated/cleaned on the target PCs here**, so live server deletion and on-device reload against generated stems remain hands-on checks.

**v2.2.0 addition:** MIDI Out feedback and LED control (pad LED notes 36–43, knob CC echo, transport play indicator), optional MIDI clock/transport output (Start/Continue/Stop, SPP on resume, 24-PPQN clock) with panic-safe output cleanup, and a simulated output path with a MIDI OUT log. Covered by Node helper tests and Chromium E2E with a fake hardware output and simulated path; physical controller LED behaviour and clock timing are unverified.

**v2.3.0 addition:** multi-song live projects with ordered per-song scene chains, UI song/scene management, a new Project MIDI action group (song/scene switching), `.prs.json` v3 with a `project` section + `stemCache` references and backward-compatible v2 import. Covered by Node tests and Chromium E2E on demo-track references; switching songs that need real Offline Library/server audio remains a manual check, and no physical LX25+ was tested.

**v2.4.0 addition:** native iOS shell in `ios/PocketRemixStudio.xcodeproj` — SwiftUI/WKWebView host serving the bundled PWA from `prs://app/`, AVAudioSession `.playback` background audio with the `audio` background mode and interruption/resume handling, WKDownload Files exports under Documents/Exports, Now Playing metadata + Lock Screen/Control Centre remote commands, and native Core MIDI fallback through `js/ios-bridge.js`. Covered by Node bridge tests, Chromium E2E with a mocked native host, and a macOS CI simulator compile; **the shell has not been run in Xcode/a simulator/on a physical iPhone here**, and no physical LX25+ was available for Core MIDI, Now Playing, Files or background-audio validation.

**v2.1.0 addition:** per-profile relative encoder modes (centre-64, two’s-complement, sign-bit) and soft takeover for absolute knobs/faders. Covered by Node unit tests and the Chromium E2E mock-hardware path; physical endless-encoder behavior and pickup feel on real hardware remain unverified.

**v2.0.0 verification boundary:** the Windows/Linux executables are built in CI but were **not launched on the target Ryzen PCs**, and **no physical Nektar Impact LX25+ was tested**. Audible desktop audio, Voicemeeter/PipeWire/PulseAudio routing, Electron Web MIDI with real hardware and real Demucs CUDA runs remain hands-on checks. Everything else below is either verified automatically or explicitly marked as pending.

## v2.0.0 expansion snapshot

| Area | Progress | State |
| --- | --- | --- |
| Native iOS shell (SwiftUI/WKWebView, iOS 16+) | Complete source; CI simulator compile; needs device validation | Serves the bundled PWA at `prs://app/index.html` with no duplicated web files. AVAudioSession `.playback` + `audio` background mode/interruption handling; WKDownload exports saved to Documents/Exports with Files sharing; Now Playing + remote Play/Pause/Toggle/Stop/seek; Core MIDI fallback feeding the existing `MidiController`. **Not run on a simulator or physical iPhone in this environment; background audio, Lock Screen, Files saving and Core MIDI hardware need hands-on checks.** No IPA/TestFlight/App Store packaging; no AppIcon set is bundled yet. |
| Native iOS Share sheet (WAV takes/bounces and `.prs.json`) | Complete source and bridge; automated with a mocked native host; needs iPhone validation | Sessions switches the Latest take and Project file buttons to **Share audio file** / **Share Project** only when `window.prsNative.shareFile` is reported. Base64 payloads travel in 384K-char chunks to Swift, which reassembles a temp file under tmp and presents `UIActivityViewController`. PWA/desktop keep download/export labels and behavior. **Real Share sheet, temp-file write, large-file chunking and live MediaRecorder take sharing were not run on Xcode/an iPhone here.** |
| Electron desktop shell (Windows 11 x64, Linux x64) | Complete; package builds in CI | Secure `prs://` protocol, Web MIDI permission handlers, background audio, single-instance lock, external links, one-click server manager and OS sound settings shortcut. Not run on the target PCs; builds unsigned. |
| Nektar Impact LX25+ MIDI layer | Complete; automated tests | Pad Map 1 notes 36–43, official Preset 1/4/5 auto-detection, configurable preset, profiles, channel filter, input monitor, reconnect, stuck-note guard and panic. **Physical LX25+ unverified; transport CC 102–107 is a Learnable community convention.** |
| Profiles, mapping editor and MIDI Learn | Complete; automated tests | Four built-in profiles + custom profiles, Program Change switching, 29 logical controls, any-action dropdowns, exact-channel Learn overrides, conflict removal, keyboard-zone Learn, auto-save/restore and JSON export. |
| Virtual LX25+ surface and chromatic sampler | Complete; automated tests | 6 transport buttons, 8 pads, 25 keys, 8 knobs, fader, bend, mod, footswitch. Sampler uses first captured sample or synth, 12 voices, pitch bend ±2 semitones, vibrato. |
| Redo history and grouped continuous MIDI undo | Complete; automated tests | Undo/Redo buttons, Ctrl/Cmd+Z / Shift+Z / Y, redo cleared on new change, ~450 ms gesture grouping. |
| Portable `.prs.json` project files | Complete; automated round-trip (v3) | Exports the multi-song live project with scene chains, sessions, preferences and MIDI config; v2 single-song files still import. Audio is not embedded; `stemCache` hints (offline ID, server path, hash) travel per song. E2E covers export/import, multi-song state/scene switching and reload persistence; actual download/file-picker and different-track pending flow remain manual checks. |
| Multi-song projects & scene chains | Complete; automated on demo references | Sessions → Project songs & scenes stores up to 32 songs with per-song track/stem-cache hints, mix/FX/quantize/loop/cues/pad banks and up to 32 scenes each. UI and Project MIDI actions switch songs/scenes; the live project auto-saves to `localStorage`. E2E covers demo-track switching, scene launch, v3 round-trip and reload; switching real Offline Library/server tracks needs manual validation. |
| Stem cache management & cleanup | Complete source; automated with mocked/seeded caches | Music → Stem cache shows offline audio, server stems and total sizes, merges offline+server entries by full hash or 20-char prefix, and warns about saved-session/project/loaded-track references before per-row Delete or Clear all. Server exposes `GET/DELETE /api/cache` and `DELETE /api/cache/{id}`; uploads and active jobs are kept, and session/project `stemCache` hash links are never mutated. E2E uses a mocked server cache and offline metadata; real Demucs cache population/cleanup on the target Windows/Linux PCs still needs a hands-on check. |
| Music library & cache search and filters | Complete source; automated with mocked/seeded libraries | Search fields above the Offline Library, Server Music Library and Stem cache rows match names, filenames/paths and hash prefixes; Stem cache adds All / Offline only / Server only / Both / Referenced chips and Largest first sorting, combining search+filter and showing `N of M` counts and empty states. View-only: cache summary totals and hash links stay intact. E2E uses mocked server data and seeded offline metadata; real iPhone keyboard/VoiceOver input and real PC server files remain hands-on checks. |
| Desktop one-click local server manager | Complete; needs hands-on first run | Copies bundled server scripts to user-data, streams install log, installs PyTorch/Demucs, starts/stops on 127.0.0.1:8000, waits for health, fills URL. Python + FFmpeg remain prerequisites. |
| Automated tests/CI/releases | Complete; see TESTING.md | Node unit tests, Chromium E2E, Python API tests, CI build matrix and versioned GitHub Release workflow (auto-publishes on main for the package version or on `v*` tags). Build/log results are recorded in the latest Actions runs and Release page. |
| Original v1.0 PWA scope | Preserved | All v1.0 features and caveats below still apply. Six-tab UI, MIDI view, project files and new modules added; service worker bumped to `pocket-remix-v3`. |

## v1.0 progress snapshot (still true for the PWA)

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
3. **Background/lock-screen audio processing is unsupported by iOS web apps.** Web Audio is suspended when the page is backgrounded/locked. The v2.4.0 native iOS shell adds AVAudioSession `.playback` and the `audio` background mode to lift this limit, but it still needs on-device validation; WebKit may still throttle JavaScript timers while backgrounded. The PWA itself is unchanged.
4. **Bluetooth adds wireless latency** (commonly ~120–250 ms). Pad triggering is quantized, but tight feel needs wired/phone audio. This is platform/hardware, not an app bug.
5. **BPM detection is heuristic.** It is accurate on steady click/electronic tracks and can misread syncopated or rubato material. Tap tempo and Edit BPM are available.
6. **Instant DSP split is not AI.** It uses center extraction, band filtering, transient gating and residual "other". Bleed is expected, especially on dense stereo mixes. Use the Demucs server for clean stems.
7. **In-browser neural ONNX separation is not bundled.** Research showed it is feasible but slow and memory-heavy on an iPhone 11. The server path is provided instead.
8. **Spotify streams are not remixable.** Spotify's platform/DRM/policy is the boundary; the app keeps Spotify playback official and only processes imported owned/authorized files.
9. **Service worker was unavailable in the preview WebKit view.** Offline app-shell installation and Safari's manual Add to Home Screen still need a normal Safari check.
10. **The optional Demucs server has not been run on the user's PCs.** Its install/run scripts, caching, CORS, queue and CUDA-OOM fallback are implemented and reviewed; Python API tests run without PyTorch/Demucs. The desktop one-click install/start/stop path needs a first real run on Windows 11 and Zorin.
11. **No physical Nektar Impact LX25+ was tested in v2.0.0.** Pad notes and Preset 1/4/5 CCs come from Nektar's official manual; transport CC 102–107 is a community Ardour convention. Use Learn if your unit sends different messages.
12. **Desktop binaries are CI-built and unsigned.** They were not launched or auditioned on the Ryzen 9 5950X / RTX 3060 Ti / 32 GB Windows 11 PC or the Ryzen 7 2700 / RTX 2070 / 16 GB Zorin PC. SmartScreen warnings, AppImage FUSE, `.deb` dependencies, Voicemeeter and PipeWire/PulseAudio/ALSA routing, and Electron Web MIDI permission with a real controller need hands-on checks.
13. **Web MIDI availability varies in browsers/iOS.** The desktop app registers MIDI permissions itself; the PWA depends on Safari's Web MIDI support and the secure-context permission prompt. In the native iOS shell, Web MIDI is tried first and Core MIDI is used when Web MIDI is unavailable, fails, or lists no ports while Core MIDI sees hardware. The virtual LX25+ surface works everywhere; Core MIDI hardware routing still needs a physical device check.
14. **Headless E2E has no audible output and no physical MIDI ports.** It verifies JS/Web Audio graph paths, DOM, MIDI routing/simulation, undo/redo, mapping editor/Learn, sampler voice counting and panic, but not speakers, latency, or hardware reconnection.
15. **Project import does not embed audio.** Pointing at the same offline library entry or loading the matching track is required; for non-demo tracks without matching IDs, pending project settings wait for the next loaded track. Multi-song projects and scene chains reference audio too: `stemCache` hints (offline ID, server path, hash) are preserved, and switching a song resolves the demo, Offline Library or local server track. E2E covers project export/import, multi-song/scene switching on demo-track references and reload persistence; picking/importing an actual `.prs.json` file through the file picker, switching across real Offline Library/server tracks and the pending different-track flow remain manual checks (the non-native `.prs.json` download itself is exercised by Playwright).
16. **The native iOS shell is compiled in CI but has not been run on a simulator or real iPhone here.** Lock-screen/background playback, Now Playing/remote commands, Files app export visibility, real WKDownload naming, interruption/resume and Core MIDI with a physical LX25+ all require the manual checklist in [ios/README.md](../ios/README.md). The app is a source target: no IPA/TestFlight/App Store build or signing team is included; no AppIcon image set is bundled yet (add a 1024 px icon before distribution). WebKit may treat the local `prs://` scheme as not secure for Web MIDI/AudioWorklet; Core MIDI is the MIDI fallback and AudioWorklet has the existing turntable-linked fallback.
17. **Stem-cache cleanup was exercised with seeded/mocked caches, not a live Demucs run.** Node tests cover the pure hash/reference/merge helpers, Python tests seed completed cache folders and cover the cache endpoints without PyTorch/Demucs, and Chromium E2E uses a mocked server cache plus mocked Offline Library metadata (no IndexedDB writes). Actual cache population by Demucs, deleting real stems on the RTX 3060 Ti / RTX 2070 PCs, and the browser reload of a cache-deleted Offline Library entry still need a hands-on check. Deleting a cache never removes the uploaded originals in `data/uploads` and never rewrites session/project/`.prs.json` hash links.
18. **The native Share sheet was exercised with a mocked bridge host, not a real WKWebView.** `iosCanShare()` and `iosShareBlob()` are Node-tested, and Chromium E2E checks the Share Project and WAV bounce payloads plus the non-native download fallback, but the Swift chunk reassembly, temporary-file write, `UIActivityViewController` presentation, iPad popover anchoring, share cancellation and a live MediaRecorder take share all still need the manual checklist in [ios/README.md](../ios/README.md). The PWA and desktop continue to download/save as before; no Share sheet is expected there.

## Unfinished features / next validation

- Manual validation of switching project songs across real Offline Library/server tracks and their scene chains (E2E uses demo-track references); this includes missing-audio error handling and non-demo track reloads.
- Manual validation of the native iOS shell on a Mac, simulator and iPhone 11 (background/lock-screen playback, Lock Screen/Now Playing controls, Files exports, the native Share sheet for project/WAV files including large-file chunking and iPad popover, Core MIDI with the LX25+ over USB, interruption/resume, local-network server access); plus iPhone code signing/TestFlight and a 1024 px marketing icon for distribution.
- On-device neural separation via ONNX/WASM (M2).
- Physical LX25+ validation on Windows/Linux/iPhone (pad map, presets, transport CCs, footswitch), plus relative encoders/soft takeover/MIDI Out.
- Real-account Spotify login/playback validation and Web Playback SDK check on Safari/home-screen.
- Demucs first-run on RTX 3060 Ti and RTX 2070 (VRAM, speed, FFmpeg formats) via manual scripts and desktop one-click installer, including populating and deleting a real **Stem cache** entry from Music → Stem cache and confirming the reload after re-preprocessing.
- Desktop launch/audible test on the target Windows 11 and Zorin PCs; Voicemeeter/PipeWire/PulseAudio routing check.
- First foreground live recording take.
- Code signing and checksums for desktop artifacts; packaged local server installer/runtime.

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
| `js/server-client.js` | Client for the optional local Demucs server, including cache list/delete/clear calls. |
| `js/cache-utils.js` | Pure stem-cache helpers: hash/prefix matching, cache-reference detection/description, row merging, library/cache search, filter chips and largest-first sorting. |
| `js/spotify.js` | Official PKCE, Web API browsing/control and Web Playback SDK layer. |
| `server/` | Optional FastAPI + Meta Demucs server, Windows/Linux setup scripts (Windows installer supports `-NoPause` for the desktop app). |
| `js/midi-profiles.js` | Pure LX25+ presets, logical controls/actions, default profiles, Learn overrides, source display and StuckNoteGuard. |
| `js/midi-engine.js` | Web MIDI access (with native Core MIDI fallback), hot-plug reconnection, channel filter, preset detection, profiles, Learn, Program Change, monitoring, panic and virtual simulations. |
| `js/midi-sampler.js` | Chromatic sample/synth voices, pitch bend, vibrato, voice stealing and release paths. |
| `js/ios-bridge.js` | Optional iOS shell bridge: native Share sheet capability/payload shim, Core MIDI Web-MIDI-like shim, MIDI packet splitting, Now Playing/remote command/download filename hooks; no-ops in a browser. |
| `js/desktop-bridge.js` | Browser/Electron abstraction and fallback messages; no Electron-only APIs leak into the PWA. |
| `desktop/main.js`, `desktop/preload.js`, `desktop/make-ico.mjs` | Electron shell: `prs://` protocol, MIDI/audio permissions, server workspace copy/install/start/stop/log, OS sound settings, fullscreen, secure IPC bridge, ICO/PNG icon generation. |
| `ios/` (`PocketRemixStudio.xcodeproj`, `PocketRemixStudio/`) | Native SwiftUI/WKWebView iOS shell: prs:// scheme handler, AVAudioSession background playback, Files exports, native Share sheet (`UIActivityViewController`), Now Playing, Core MIDI bridge, Info.plist and web asset references; see `ios/README.md`. |
| `package.json` | Pinned Electron 31.7.7, electron-builder 25.1.8, Playwright 1.49.1, png-to-ico 2.1.8; NSIS/portable/AppImage/deb config. |
| `tests/index.html`, `tests/run-tests.js` | Browser-run test page (existing DSP checks). |
| `tests/node/midi-profiles.test.mjs`, `tests/node/ios-bridge.test.mjs`, `tests/node/cache-utils.test.mjs` | Node unit tests: presets, routing, profiles, Learn, keyboard zone, sources, StuckNoteGuard, MIDI Out; iOS bridge no-op path, Share sheet capability/base64 payload, MIDI packet splitting and native Core MIDI fallback; cache hash/prefix matching, reference warnings, offline+server merging, library/cache search and filter/sort helpers. |
| `tests/e2e/run-e2e.mjs` | Headless Chromium E2E: DSP page, app launch/demo, MIDI simulation, undo/redo, virtual surface DOM, mapping editor persistence, Learn, sampler, panic, multi-song projects, mocked native iOS shell bridge with Share sheet checks, non-native download check and stem-cache cleanup with search/filter/sort checks against a mocked server. |
| `tests/server/test_server.py` | Python API tests without PyTorch/Demucs. |
| `.github/workflows/ci.yml`, `release.yml` | CI tests/builds (including a macOS iOS-shell simulator compile in `ci.yml`) and the versioned GitHub Release workflow for desktop installers. |
| `docs/RESEARCH.md` | Research findings, sources, architecture decisions and benchmark notes. |
| `docs/MIDI_GUIDE.md`, `docs/HARDWARE_COMPATIBILITY.md`, `docs/RELEASE_NOTES.md` | MIDI mapping/setup guide, compatibility/verification report and v2.0.0 release notes. |
| `ROADMAP.md` | Future milestones and platform boundaries. |

## How another agent should continue

1. Read [README.md](../README.md), [docs/RESEARCH.md](RESEARCH.md), [docs/MIDI_GUIDE.md](MIDI_GUIDE.md) and this file.
2. Run `npm run test:midi`, `npm run test:e2e` (after `npx playwright install chromium`) and `python -m pytest tests/server -q`; check GitHub Actions for desktop builds.
3. Do not claim Windows/Linux desktop or physical LX25+ verification without real run logs/artifacts or hardware evidence. Transport CC 102–107 and Preset 2/3 behavior are explicitly unverified on hardware.
4. Open the PWA preview on an iPhone/Safari, open `/tests/` from the same origin, and run the browser tests; verify MIDI view/Web MIDI availability and the new project import/export on-device.
5. Check the known issues list before changing audio-engine, storage or MIDI routing code.
6. Preserve the ArrayBuffer IndexedDB format and retry/timeout guards; they work around verified WebKit suspension/abort behavior.
7. Preserve `messageToSource().value01` normalization for CC/note messages; continuous MIDI actions and sampler velocity depend on it.
8. Preserve the stuck-release rule in `MidiController._releaseEntry` (only `synth.play`/momentary actions receive off-dispatches) so panic/blur does not retrigger pads or toggle stems.
9. Do not route Spotify audio through the stem graph; it is DRM-protected and Spotify policy disallows altering it.
10. If adding native iOS wrappers, keep the PWA as the reference engine and avoid duplicating DSP logic until tests exist.
11. Update this status file, `ROADMAP.md`, `docs/TESTING.md`, `docs/RELEASE_NOTES.md` and `docs/HARDWARE_COMPATIBILITY.md` with every verified change.
