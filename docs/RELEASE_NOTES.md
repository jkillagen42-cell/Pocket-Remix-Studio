# Pocket Remix Studio v2.8.0 — Release Notes

This candidate adds the **Clone Hero performance bridge** for Backstage. It loads the original audio files of the Clone Hero chart that Backstage prepares on its authenticated loopback `ghost/v1` API and shows only the channels that really exist in the chart.

## What’s new

- **Dynamic original-stem mixer**: `js/audio-engine.js` now builds mixer channels for exactly the stem keys of the prepared chart (1 to 15 channels). Lead guitar, rhythm guitar, bass, drums, vocals, keys, backing/master mix, crowd and numbered drum/vocal channels appear only when the chart contains them. A chart with one mixed audio file shows one **Master mix** channel. Every channel has volume, mute, solo, meter, waveform and its own FX target and rack. The four-stem demo, local files, AI separation and the standalone workflow are unchanged.
- **Bridge controller**: new pure module `js/clone-hero-bridge.js` subscribes to `ghost/v1` state and the SSE `performance` event, downloads stems with the `X-Ghost-Token` header only, loads or unloads the prepared song, applies routing guards, stores the manual latency offset and reports Pocket Remix’s own transport with `clockSource: "manual"`.
- **Clone Hero Performance panel**: shows connection, Backstage status, current song, the real channel list, routing mode, latency compensation (`-5000..5000 ms`, saved in `localStorage` as `prs_clonehero_latency_v1`), **Sync start**, **Pause Pocket Remix** and **−50 / −10 / +10 / +50 ms** nudges. The panel states: manual synchronization only, no automatic clock and drift is not measured.
- **Duplicate playback protection**: in **Normal Clone Hero** (default) and **Monitoring**, a loaded Clone Hero track stays paused and is muted at a dedicated track routing gain in Pocket Remix. The Play button, MIDI Play/Pause and Sync start refuse to start playback and show the routing note. Only **Live Remix Performance** lets Pocket Remix play; the note tells the user to set Clone Hero song and instrument music volumes to 0 in Clone Hero’s own settings. Pocket Remix never mutes Clone Hero.
- **Nektar LX25+ Clone Hero profile**: a fifth built-in profile `lx25-clonehero` is appended after the original four. Knobs 1–8 control Lead guitar, Rhythm guitar, Bass, Drums, Vocals, Keys, Master mix/Backing and Other. Pads, transport, keyboard zone, wheels, footswitch and master fader keep their existing mappings. New stem actions cover guitar, rhythm, keys, song, crowd, vocals 1/2 and drums 1–4. The original `lx25-studio`, `lx25-live`, `lx25-sampler` and `universal` profiles are unchanged. The Backstage-side `Nektar-LX25-Final.json` is not touched.
- **Offline**: the bridge is inactive without a Backstage session. The service worker app shell cache is `pocket-remix-v12` and includes the new module.
- **Nektar LX25+ dual-bank support from the Responsive build is preserved**: the Responsive-source change in `PocketRemixStudio-Responsive-work` adds the separate **FX bank (Mixer button)** controls (`fxBankKnob1`–`fxBankKnob8` and an optional `fxBankFader`), additive bank learning that never steals an existing binding, and a pickup reset plus `lastKnobBank` report when the hardware bank (Inst ↔ Mixer) changes. With soft takeover off (as in the saved `lx25-studio` profile), knob and fader moves respond on the first CC after a bank switch. The saved 34 learned CC/note/bend overrides and the keyboard zone 60–84 from `Nektar-LX25-Final.json` load unchanged, and older saved profile lists get the new built-in `lx25-clonehero` profile appended. `tests/fixtures/Nektar-LX25-Final.json` and `tests/node/nektar-dualbank.test.mjs` lock this behavior.
- **Session record compatibility fix (found on the target PC)**: Backstage 0.1.3 publishes the `ghost/session.json` record with camelCase keys (`protocol`, `baseUrl`, `tokenFile`), while this app's main process only accepted those exact names. The live session check showed Pocket Remix did not auto-connect because older Backstage builds wrote PascalCase keys. `desktop/ghost-session-record.cjs` now normalizes both layouts (and it is included in the packaged app); Backstage now writes camelCase and still reads PascalCase. Regression test: `tests/node/ghost-session-record.test.mjs`.
- **Ghost client fix**: `discoverGhostSession` now calls `bridge.getGhostSession()` correctly when given the desktop preload bridge. New client calls cover `/perform/song`, `/perform/candidates`, `/perform/select`, `/perform/audio/{songId}/{stemId}`, `/perform/routing-mode` and `/perform/transport`.
- **Session restart reconnect fix (found during qualification)**: when Backstage stopped or restarted its Performance Session, Pocket Remix stayed on `ConnectionLost` with the old loopback address and token; users had to restart Pocket Remix manually. `createGhostReconnectController` now retries discovery and connection every 3 seconds while the bridge is offline, skips busy/overlapping attempts, and stops once connected. `connectBackstageGhost` wires the controller to the desktop bridge. Regression tests: `tests/node/ghost-reconnect.test.mjs` (3 tests).

## Verification in this candidate build

- Node tests: 56 passed (47 previous tests + 5 dual-bank/Nektar preservation tests + 1 session-record test + 3 reconnect tests; includes 12 bridge tests).
- Browser E2E (Playwright, local Chromium): standalone `tests/e2e/run-e2e.mjs` passed 7/7 sections; `tests/e2e/clone-hero-e2e.mjs` passed 9 sections against a mock `ghost/v1` server (auth, OPTIONS, SSE, 6 real stems, combined mix, routing guard, manual sync start, latency, mute/solo/FX, MIDI profile). The MIDI DOM check now expects 38 mapping rows including the 9 FX-bank controls.
- Windows x64 build: local unsigned build and unpacked Electron smoke test on the target PC (app 2.8.0, `ghostPanel`, 3 routing options, manual-sync note, 4 default strips, 5 MIDI profiles). Physical checks on the target PC (real Backstage session, real `.sng` charts, Clone Hero `currentsong.txt`, Nektar LX25+ hardware, audible output and timing) are still pending.

---

# Pocket Remix Studio v2.7.0 — Release Notes

This release adds a native iOS Share sheet action through the shell bridge so WAV takes, WAV bounces and `.prs.json` project files open the system Share sheet directly from Sessions, while the PWA and desktop keep their existing download/export behavior.

## What’s new

- **Native Share sheet bridge**: `js/ios-bridge.js` exposes `iosCanShare()` (true only when the injected shell reports a `shareFile` method) and `iosShareBlob()`, which base64-encodes the file and sends its filename, MIME type and data to `window.prsNative.shareFile`. The injected `PRSNativeBridge.js` forwards the payload to Swift in 384K-character `shareBegin` / `shareChunk` / `shareEnd` messages (with `shareCancel` cleanup), so multi-megabyte WAVs do not arrive as one huge `WKScriptMessage`. `NativeBridge.swift` reassembles the chunks, writes a sanitized temp file under the app’s temporary `Pocket Remix Share` folder, and `WebAppHost.swift` presents `UIActivityViewController` from the top view controller (anchored for iPad popover).
- **Sessions integration**: the Latest take button (live takes and WAV bounces) and the Project file button are labeled **Share audio file** and **Share Project** only when the native bridge reports sharing is available; tapping them opens the system Share sheet with the same filename, MIME type and file content. Status messages and toasts say “Share” in the native shell. The project file still contains the `.prs.json` v3 project, sessions, preferences and MIDI data.
- **PWA and desktop unchanged**: without `prsNative.shareFile`, the buttons keep the **Download audio file** and **Export Project** labels, and `downloadBlob` / WKDownload filename hints behave exactly as before. MIDI config export is untouched.
- **Free iPhone installation + offline PWA + standalone GitHub Pages hosting**: [README.md](../README.md), [docs/INSTALL_IPHONE.md](INSTALL_IPHONE.md) and [docs/PUBLIC_HOSTING.md](PUBLIC_HOSTING.md) give the permanent HTTPS link <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> and simple Safari **Add to Home Screen** steps. The PWA is hosted free and independently of FreeMilk on GitHub Pages from the separate public repository `jkillagen42-cell/pocket-remix-studio-app`; this development repository stays private and only the allow-listed static PWA files (the app, manifest, service worker, icons, public README, `.nojekyll` and the Pages workflow) are published there. The repository was created and seeded through the connected FreeMilk GitHub integration; GitHub Pages' source was then set once to **GitHub Actions**, because the Actions `GITHUB_TOKEN` cannot create a Pages site (`Resource not accessible by integration`). `.github/workflows/pages.yml` in the public repository deploys the static files on every push to `main`. `.github/workflows/publish-public-pwa.yml` and `scripts/sync-public-pwa.mjs` optionally stage, validate (including every local `index.html`/`sw.js` reference) and force-push a single fresh commit to the public repository's `main` on PWA-changing pushes or manual dispatch when the `PUBLIC_PAGES_TOKEN` secret is set, skipping cleanly otherwise; without the secret, a FreeMilk chat can republish with the connected GitHub account. No paid hosting, sign-in, Apple Developer account, Mac, subscription, paid API or cloud processing is needed; the optional Demucs server runs on your own PC and Spotify is optional. The in-app Guide explains the same Safari steps. The earlier temporary preview link hosted inside FreeMilk is no longer needed: the GitHub Pages address is the permanent installation link.
- **Optional native iOS shell — FreeMilk iOS Builds research**: FreeMilk is free and ad-supported, with a daily model allowance; remote-Mac compiling and the streamed simulator preview cost $0. Its documentation separates a simulator preview from an installed device build: installing on your own iPhone needs code signing/device setup. FreeMilk's Terms require your own $99/year Apple Developer Program membership for TestFlight, the App Store and paid distribution (eligible nonprofits, accredited educational institutions and government entities can request a fee waiver). Free Personal Team signing through Xcode is $0 but needs a Mac + USB and expires every 7 days; FreeMilk can export the complete Xcode project. The installable PWA is therefore the recommended completely free, no-signing route; the native iOS shell / iOS Builds remain optional and untested on a physical iPhone here. Sources are linked in [docs/INSTALL_IPHONE.md](INSTALL_IPHONE.md).

- **Live input prototype**: Music → **Live audio input engine** starts a 220 Hz test tone, an iPhone microphone/USB interface (`getUserMedia`) or a 16-bit stereo WebSocket stream from the optional PC server, routed into the existing mixer, FX, master EQ, limiter and recording. `server/live_input.py` adds `/api/live/sources` and `/ws/live` with optional Windows WASAPI loopback (PyAudioWPatch) and Linux PulseAudio/PipeWire monitor capture (`pactl` + `parec`); `server/bench_live.py` measures htdemucs chunk RTF and peak VRAM on your own PC. Research and sources (iPhone limits, Spotify DJ/Developer Policy, WASAPI/Voicemeeter, PipeWire, Demucs/Spleeter, WebRTC) are in [docs/LIVE_INPUT_RESEARCH.md](LIVE_INPUT_RESEARCH.md); real-device microphone permission/latency, system capture and GPU RTF still need hands-on checks.

## Verification and limits

- **New tests**: Node tests cover `iosCanShare()` (browser, native host with and without `shareFile`, host returning false) and `iosShareBlob()` chunked base64 payload round-trip for a 7,000-byte WAV (filename, MIME type and decoded bytes). Chromium E2E adds a mocked native-shell check for **Share Project** (valid `.prs.json` v3 payload decoded from the shared base64, no download hint) and a WAV bounce export → **Share audio file** (RIFF/WAVE header, size, no download hint); the non-native page keeps **Export Project** and downloads a real `.prs.json` via Playwright. CI compiles the Swift target for the iOS Simulator. PWA verification adds `tests/node/pwa.test.mjs` (manifest metadata, real 180/192/512 PNG dimensions, every `APP_SHELL` file exists, full ES-module import graph cached, install/activate/fetch handlers) and Chromium E2E step 7/7: the real service worker registers and controls the page, its cache contains the page, manifest, CSS, JS modules, worklets and icons, then with **offline mode enabled** the page reloads from the service-worker cache and launches the 19.2 s / 100 BPM demo. The WAV Share header check now reads the four-byte `WAVE` tag, so the v2.7.0 E2E suite completes.
- **Not run here**: no Mac/Xcode/simulator/iPhone run was available, so the real `UIActivityViewController` presentation, temp-file write, chunked `shareBegin` / `shareChunk` / `shareEnd` delivery for large files, iPad popover anchoring, share-sheet cancel/completion and sharing a live MediaRecorder take (same button path as WAV bounces) still need the manual checklist in `ios/README.md`. The PWA offline check runs in headless Chromium against a local `127.0.0.1` static server, not Safari HTTPS or a Home Screen app: physical iPhone Home Screen installation, standalone launch and iOS storage persistence require the on-device check in [docs/INSTALL_IPHONE.md](INSTALL_IPHONE.md). The live public GitHub Pages check (2026-12-18) verified the HTTPS page with title **Pocket Remix Studio**, no sign-in and no other host, Launch Studio running the Neon Nights demo, the `standalone` manifest with relative start URL/scope, real 192×512×180 PNG icons all returning 200, and every one of the 25 `APP_SHELL` entries returning 200. The inspecting browser exposed no Service Worker API (`navigator.serviceWorker` was undefined), so real service-worker registration/activation and the populated `pocket-remix-v11` cache still need a real Safari check; the app is also fully usable online without it. See [docs/PUBLIC_HOSTING.md](PUBLIC_HOSTING.md) for the full verification record and the optional auto-publish token. Optional native iOS shell / FreeMilk iOS Builds signing were researched from FreeMilk's documentation, not run on an iPhone. Desktop binaries remain unsigned/unrun on target PCs, physical LX25+ and Spotify account checks remain pending, and all v2.6.0/v2.5.0/v2.4.0/v2.3.0/v2.2.0/v2.1.0/v2.0.0 limits remain.

---

# Pocket Remix Studio v2.6.0 — Release Notes

This release adds search and filters to the Music library and stem cache, making it quick to find a song, filename or hash prefix and to track down the largest caches.

## What’s new

- **Search fields**: Music now has a search field above the Offline Library, above the Server Music Library and above the Stem cache list. Each filters rows live (case-insensitive substring) by song name, filename/path or hash prefix; offline audio can be found by its content hash prefix, server files by folder/filename, and stem-cache rows by title, offline/server filenames or full/20-character hash prefixes. The library counts show `N of M` while a search is active, and an empty-state note appears when nothing matches; clearing the field restores every row.
- **Stem cache filter chips**: the Stem cache panel gains **All**, **Offline only**, **Server only**, **Both** and **Referenced** chips. They combine with the search field, keep the existing size cards showing full cache totals, and use the same saved-session/project/loaded-track reference detection as the delete warnings. The active chip is exposed with `aria-pressed`.
- **Largest-first sort**: a **Largest first** button toggles the cache list between alphabetical and largest-total-cache-first (offline + server bytes), with ties staying alphabetical. Summary cards and the Clear all/Delete actions keep using the full cache, not just the visible rows.
- **No data changes**: search, filters and sort are view-only. They do not modify the Offline Library, server cache, saved sessions, projects or `.prs.json` files.

## Verification and limits

- **New tests**: Node unit tests (`tests/node/cache-utils.test.mjs`) cover search query normalization/matching for library and cache rows, filter-chip decisions, invalid filter fallback, and non-mutating largest-first sorting with ties. Chromium E2E adds live search checks for all three lists (name, filename/path, hash prefix and empty state), chip filtering (including combined search + filter), largest-first toggling and reset back to the default view before the cleanup flow. The earlier mocked stem-cache E2E page also had its startup overlay handled so the Music tab can be opened reliably.
- **Not run here**: the E2E search/filter checks use mocked server library/cache data and seeded offline metadata, not a real PC Demucs cache or IndexedDB audio. Search/filter behavior on a physical iPhone keyboard and VoiceOver text-entry remains unverified; real Demucs cache cleanup on the target Windows/Linux PCs still needs a hands-on check. Desktop binaries remain unsigned/unrun on target PCs, the native iOS shell still needs Xcode/iPhone validation, and no physical LX25+ or Spotify account was available.
- All v2.5.0/v2.4.0/v2.3.0/v2.2.0/v2.1.0/v2.0.0 limits remain.

---

# Pocket Remix Studio v2.5.0 — Release Notes

This release adds stem-cache management and cleanup: one per-song view of offline audio and server cached stems, reference warnings before removing audio, and safe per-entry or clear-all cleanup that keeps project and session hash links.

## What’s new

- **Music → Stem cache panel**: summary cards show offline audio size/track count, server stem-cache size/count, and total cache size. Each row merges an Offline Library track with every matching server cache by content hash (including legacy caches that expose only a 20-character job-id prefix); unmatched server entries appear as their own rows. Rows show offline/server/total bytes and hash prefix, plus a reference note naming saved sessions, live-project songs or the currently loaded track that still point at that cache.
- **Per-song Delete**: removes the offline audio and every matching server cache for that row (server removal only while the local server is online). A confirmation warns about affected saved sessions/projects and explains that hash links are kept; cancelling changes nothing. The Offline Library’s own row **Delete** and Settings **Clear Offline Library** stay offline-only but now include the reference warning.
- **Clear all cached stems**: removes all offline audio and (when the server is online) all non-active server caches; queued/processing job folders are skipped, and uploaded originals are not touched. The confirmation lists reference names and explains the kept hash links. A **Refresh server cache** button reloads sizes from the PC.
- **Server cache API + hash hints**: job and cache responses now include the full content `hash`, `hash_prefix` and `library_path`; `GET /api/cache` reports `cache_dir`, `count`, `total_bytes` and per-entry `cache_bytes`/`stem_bytes`; `DELETE /api/cache/{id}` removes one entry (`400` invalid, `404` missing, `409` while queued/processing) and `DELETE /api/cache` clears all non-active entries. Removed entries disappear from `/api/jobs/{id}`; uploads stay.
- **Pure helpers and UI**: `js/cache-utils.js` centralises hash/prefix matching, id/hash/path reference detection, reference descriptions and offline+server row merging; `js/server-client.js` adds cache fetch/delete/clear calls. Saved sessions, live projects and exported `.prs.json` files are never mutated by cache deletion, so `stemCache` hash links survive.

## Verification and limits

- **New tests**: Node unit tests (`tests/node/cache-utils.test.mjs`) cover hash/prefix matching, reference detection/description and offline+server row merging without mutating inputs. Python server tests seed completed cache folders and cover `/api/cache` sizes/hashes/prefixes, single-entry delete, missing/invalid ids, job lookup after delete and clear-all. Chromium E2E adds a mocked-server page covering merged rows, summary sizes, cancelled delete, reference warnings, row Delete (offline + server), hash-link preservation, Clear all and the empty state. CI runs all three suites.
- **Not run here**: the server cache endpoints and tests run without PyTorch/Demucs, so a real Demucs cache population/cleanup on the target Windows/Linux PCs and on-device cache deletion against a live server still need a hands-on check. Desktop binaries remain unsigned/unrun on target PCs, the native iOS shell still needs Xcode/iPhone validation, no physical LX25+ or Spotify account was available, and the app was not run on a physical iPhone here.
- All v2.4.0/v2.3.0/v2.2.0/v2.1.0/v2.0.0 limits remain.

---

# Pocket Remix Studio v2.4.0 — Release Notes

This release adds a native iOS shell around the existing PWA: a SwiftUI/WKWebView app with AVAudioSession background playback, Files exports for takes/exports, Now Playing and lock-screen controls, and a native Core MIDI fallback when Web MIDI is insufficient.

## What’s new

- **SwiftUI + WKWebView iOS shell** in `ios/PocketRemixStudio.xcodeproj` (deployment target iOS 16.0, iPhone family). It serves the bundled PWA from a local `prs://app/index.html` scheme using the repository’s existing `index.html`, `css/`, `js/`, `icons/`, `manifest.webmanifest` and `sw.js` as Xcode resource references, so there is no second copy of the web app to maintain.
- **Background audio**: `AVAudioSession` uses the `.playback` category, the target declares the `audio` background mode, and the shell activates the session while the transport is playing and deactivates it on pause/stop. Interruptions pause the web engine and resume it when iOS returns `shouldResume`; media-services resets reconfigure the session.
- **Files sharing for takes/exports**: WKWebView downloads are handled with `WKDownload` and saved under **Files → On My iPhone → Pocket Remix → Exports**. `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace` expose the folder in the Files app, and the web app sends its intended filename before each download so WAV takes, WAV exports, `.prs.json` projects and MIDI config JSON keep their names instead of generic blob names.
- **Now Playing integration**: the Lock Screen and Control Centre receive the loaded track title, original/neural/import source line, duration, elapsed time, playback rate (following the app’s tempo control) and play/pause state. Remote commands for Play, Pause, Toggle, Stop and scrubbing/seek control the same Web Audio engine, and the JS side re-syncs metadata on transport, track, tempo, seek and visibility changes.
- **Native Core MIDI fallback**: the shell exposes Core MIDI sources and destinations through a Web-MIDI-like shim (`js/ios-bridge.js` + `CoreMidiBridge.swift`). `MidiController` still tries Web MIDI first; when Web MIDI is missing, rejects, or lists no ports while Core MIDI sees hardware, it uses Core MIDI automatically with the same profiles, Learn, virtual surface, MIDI Out feedback, LED state, clock and panic paths. Incoming Core MIDI packets are split into individual messages with running-status and SysEx handling; outgoing feedback/clock bytes go to the selected Core MIDI destination.
- **Shell-aware UI and bridge**: `js/ios-bridge.js` is an optional bridge like `js/desktop-bridge.js`; browser/PWA builds degrade cleanly. The Desktop & audio panel shows the iOS shell status instead of “Browser mode”, MIDI status mentions native Core MIDI when it is active, and JavaScript alert/confirm/prompt dialogs are presented natively (so session/scene names and confirmations work inside WKWebView).

## Verification and limits

- **New tests**: Node tests cover the bridge no-op path, MIDI packet splitting (running status, split packets, two-byte messages, real-time/SysEx) and the native Core MIDI shim backing `MidiController` (port listing, hot-plug state changes, incoming pad 1 routing and outgoing LED feedback). Chromium E2E adds a mocked native-shell page covering Core MIDI fallback input/output, Now Playing metadata, remote play/seek/pause commands and the Files export filename hint. CI adds a `macos-latest` job that compiles the SwiftUI/WKWebView target for the iOS Simulator with signing disabled.
- **Not yet run on real iOS hardware here**: the shell was **not launched in Xcode, a simulator or on a physical iPhone in this environment**, and no physical Nektar Impact LX25+ was available. Background/lock-screen playback, Now Playing/Lock Screen controls, real Files saving, Core MIDI with the LX25+ over a USB adapter, interruption/resume and local-network server access are compile- and bridge-tested only and still need the manual device checklist in `ios/README.md`.
- **WebKit limits remain**: background audio is provided by AVAudioSession + the `audio` background mode, but WebKit may still throttle JavaScript timers when backgrounded (affecting JS-scheduled loops or MIDI clock output). Web MIDI/AudioWorklet/secure-context APIs depend on how WebKit treats the local `prs://` scheme; the PWA falls back for AudioWorklet/Web Crypto, and Core MIDI covers MIDI when Web MIDI is unavailable.
- **No IPA/TestFlight/App Store packaging**: the deliverable is an Xcode source target; signing team, provisioning and distribution metadata are required from the user’s Apple account. No AppIcon image set is bundled yet (the build uses the system placeholder); add a 1024 px marketing icon before App Store submission.
- All v2.3.0/v2.2.0/v2.1.0/v2.0.0 limits remain (desktop binaries unsigned and not run on target PCs, MIDI LED/clock conventions unverified on hardware, Demucs/Spotify not hands-on verified).

---

# Pocket Remix Studio v2.3.0 — Release Notes

This release adds multi-song live projects with ordered per-song scene chains, switchable from the Sessions UI and from new MIDI mappings, while keeping the portable `.prs.json` format and stem-cache references.

## What’s new

- **Multi-song project** in **Sessions → Project songs & scenes**: rename the project, **Add Current Song** (stores the loaded track’s reference, stem-cache hints, mixer, FX, quantize, loop, cues, pad banks, active bank/target and scene chain), **Load** or remove songs, and step **Prev/Next** song. Up to 32 songs per project; switching songs re-applies the saved state and reloads the demo, Offline Library or local-server audio only when the loaded track differs. The live project auto-saves to `localStorage` (`prs_project_v1`) and restores on reload.
- **Scene chains per song**: **Capture Scene** stores the current mixer/FX, quantize, loop, cues and pad banks plus active bank/target as a named scene; launch, reorder (↑/↓) and delete scenes from the list. Each song holds up to 32 scenes. Launching a scene applies that snapshot to the loaded song without changing the beat grid.
- **MIDI mappings**: the mapping editor gains a **Project** action group — `project.nextSong` / `project.prevSong`, `project.song:0`–`7`, `scene.next` / `scene.prev` and `scene.launch:0`–`7`. Existing default mappings are unchanged; map them to pads, footswitch or transport buttons. Pad LEDs light a mapped song/scene while it is active, and all song/scene switches re-arm relative encoders/soft takeover through the existing external-state reset. They travel in profiles, **Export MIDI Config** and project files.
- **Portable `.prs.json` v3**: exports the live multi-song project plus scene chains in `project`, while keeping the v2 top-level `track`/`grid`/`mix`/`quantize`/`loop`/`cues`/`pads`/`activeBank`/`activeTarget` fields for compatibility. Track references keep `stemCache` hints (`offlineId`, `serverPath`, `hash`) alongside the top-level fields. v2 single-song files still import as a one-song project. Audio is still not embedded; other songs wait for their track and can be loaded from Project songs & scenes.

## Scope and limits

- Switching to a non-demo song requires its audio on the current device (Offline Library entry, or the configured local server and Demucs health). If it is missing, switching reports the error and asks you to re-import the file; the project’s saved mix is not lost. Loading a matching Offline Library entry by hash/name updates the song’s reference to the found local ID while keeping other stem-cache hints.
- Scene launches are immediate snapshots (not quantized to the next beat), and scenes do not embed audio.
- No physical Nektar Impact LX25+ was available: the new Project actions were verified through Node tests and Chromium E2E using simulated/virtual controls and DOM checks, not hardware buttons or LEDs.
- All v2.2.0/v2.1.0/v2.0.0 limits remain (MIDI LED/clock conventions unverified on hardware, desktop binaries unsigned and not run on the target PCs, Demucs/Spotify not hands-on verified).

---

# Pocket Remix Studio v2.2.0 — Release Notes

This release adds MIDI Out feedback and LED control plus optional MIDI clock/transport sync for external gear, with panic-safe output cleanup and a testable simulated output path.

## What’s new

- **MIDI output routing** in **MIDI → Controller**: select **Off**, **Simulated output (record only)** or a detected hardware MIDI output, and choose the feedback/panic channel (1–16). Output selection, channel, LED feedback and clock-out settings auto-save with MIDI settings and travel in project files.
- **LED feedback (global toggle)**: sends pad LED notes 36–43 (Note On velocity 127/0 on the output channel) reflecting the active action state (muted stems, matching active loop length, reverse/isolate, capture arm, loaded sample slots, recording/play), knob CC values for continuous knob actions using the active override CC or LX25+ preset CC, and a transport play indicator on CC 106 (127 playing / 0 stopped/paused). Messages are diffed against a cache so only changes are sent.
- **Optional MIDI clock + transport out (global toggle)**: while the engine is playing, sends MIDI Start (0xFA) from the top or Song Position Pointer + Continue (0xFB) from a non-zero position, then 24-PPQN Clock (0xF8) at the current effective BPM, and Stop (0xFC) on pause/stop, profile/output changes and panic. Tempo changes reschedule the clock. Clock output is not sample-accurate and follows browser/desktop timers.
- **Panic-safe output**: Panic sends Note Off for every active feedback note, CC 123 All Notes Off, CC 120 All Sound Off, CC 64 sustain off and pitch-bend centre on the feedback channel, stops the MIDI clock and clears the LED cache so feedback re-syncs on the next poll.
- **Diagnostics/simulated path**: a **MIDI OUT** log in Diagnostics lists outgoing messages with simulated/not-delivered state; the simulated output records messages without touching hardware and is the default way to test feedback/clock without a physical controller. The app polls feedback/transport state and synchronizes on engine transport/loop/rate/grid/track events.

## Scope and limits

- LED conventions are explicit defaults, not hardware-verified LX25+ behaviour: pad LED notes 36–43, knob CC echo and transport indicator CC 106. The LX25+ may not implement every LED type; use the MIDI OUT log and adjust controller expectations accordingly. The Nektar Impact LX25+ manual has no universal LED-feedback map for these messages, and no physical LX25+ or other controller was available for testing.
- The feedback channel is one selected channel (default 1); panic cleanup is sent on that channel plus Note Offs for active feedback notes. No MIDI Out mirroring of note/pad performances beyond LED/CC/clock messages.
- Clock is output only: no MIDI clock input/follow, MTC, Song Position updates during mid-play seeks, or transport counting from external gear. Browser background throttling may affect clock jitter; the desktop shell disables background throttling.
- All v2.0.0/v2.1.0 limits remain (unsigned builds, target-PC/audible/Demucs/Spotify not hands-on verified, physical endless encoders unverified).

---

# Pocket Remix Studio v2.1.0 — Release Notes

This release adds per-profile relative/endless encoder CC modes and soft takeover for absolute knobs and faders, so physical controls do not jump when their positions or mappings differ.

## What’s new

- **Knob encoder mode (per profile):** `Absolute (0–127)` (default), `Relative · centre 64`, `Relative · two’s complement` and `Relative · sign bit`. Relative modes decode physical knob CCs that drive continuous actions into signed deltas; the first message seeds a per-profile accumulator from the current action value (centre 64 if unknown), zero steps are suppressed, values clamp at 0/127, and changing profile, mapping, preset, input or action re-seeds the accumulator.
- **Soft takeover (per profile):** absolute knobs and the fader wait until the physical control reaches or crosses the current action value before changing it. Pickup applies no jump; later CC values move the action normally. Pickup state re-arms on profile/mapping/preset/device changes and whenever external mixer state is applied (Undo/Redo, Reset, FX presets, sessions/projects, FX target change, new track).
- **MIDI view controls:** **Knob encoder mode** and **Soft takeover** in the Profiles & preset panel. Both auto-save to the active profile in `localStorage`, are copied by **New Profile**, travel in **Export MIDI Config** and `.prs.json` project files, and are included in the compatibility record. **Reset Mappings** resets actions/overrides/keyboard zone/hardware preset but keeps the profile’s encoder mode and soft takeover setting.
- **Diagnostics:** the Input monitor reports `waiting to pick up`, `picked up`, `relative +N/−N` and `at limit`. The on-screen virtual knobs/faders stay absolute and bypass relative decoding so they remain usable with any profile setting.
- **Scope:** relative decoding applies to the eight knob controls when mapped to continuous actions; the fader stays absolute. Pad/button/transport actions and non-continuous knob actions keep their existing behavior. Soft takeover is mutually exclusive with relative decoding on a knob; the fader still uses soft takeover when enabled.

## Verification and limits

- Node tests cover relative delta decoding for all three conventions, accumulator seeding/limits/isolation/clearing, soft-takeover waiting/pickup/move (including exact, upward, downward and edge targets), fader gating, unknown-target bypass and profile normalization of the new fields.
- Chromium E2E covers the MIDI-view controls and localStorage persistence, project export/import and reload restoration of encoder mode/soft takeover, and the mock Web MIDI hardware path for fader and Knob 1 soft takeover, all three relative modes with zero-step suppression, virtual-control absolute bypass and per-profile saving.
- **No physical Nektar Impact LX25+ or other endless-encoder controller was tested.** Relative conventions vary between controllers; select the one matching your unit and confirm direction/steps in the Input monitor. Physical soft-takeover feel and hardware endless encoders still need hands-on validation. Desktop binaries remain automated, unsigned builds; all v2.0.0 limitations (target-PC runs, audible routing/latency, Demucs CUDA, Spotify login, Python/FFmpeg prerequisites, project audio not embedded) still apply.

---

# Pocket Remix Studio v2.0.0 — Release Notes

Release date: 2026 (desktop/MIDI expansion).

This release keeps the iPhone PWA and adds a cross-platform desktop workstation, a full Nektar Impact LX25+ MIDI layer, performance profiles with Learn, a virtual controller, redo history, portable project files and automated build/release workflows.

## Highlights

### Desktop app for Windows and Linux
- Electron 31.7.7 shell for **Windows 11 x64** and **Linux x64 (Zorin/Ubuntu compatible)**; the existing PWA remains installable on iPhone 11 from the same preview.
- Secure local `prs://app/index.html` protocol (not `file://`), so ES modules, AudioWorklet and the service worker work unchanged.
- Web MIDI permission handling in the desktop session (MIDI/SysEx/audio/fullscreen/clipboard), background throttling disabled for uninterrupted audio, single-instance lock and external-link handling.
- One-click local server management in **MIDI → Desktop & audio**: copies the bundled FastAPI + Demucs scripts into the user-data folder, runs the Windows/Linux installer with live log output (no terminal), starts/stops the server on `127.0.0.1:8000`, waits for health, and auto-fills the server URL.
- **Open Sound Settings** shortcut for Windows (`ms-settings:sound`) and Linux (`pavucontrol`, `pwvucontrol`, GNOME Sound, KDE) plus a detected audio-output list. There is no bundled ASIO/Voicemeeter/loopback driver; routing is done in the OS.
- No terminal needed during normal use; Python 3.10–3.12 and FFmpeg remain separate prerequisites for neural stems. PyTorch/Demucs are downloaded by the installer; model weights are not bundled.

### Nektar Impact LX25+ and universal MIDI
- New **MIDI** tab with controller status, input selection, reconnect/refresh, channel filter (Omni or 1–16), auto-connect, input monitor, and diagnostics.
- Built-in **LX25+ Studio**, **LX25+ Live Remix**, **LX25+ Sampler** and **Universal MIDI** profiles. Profiles switch from the UI or by **Program Change**; custom profiles can be created/deleted; built-in profiles can be edited and reset.
- LX25+ auto-detection for official **Preset 1 (GM Instrument)**, **Preset 4 (Learn Friendly 1)** and **Preset 5 (Learn Friendly 2)** controller numbers. Pad Map 1 notes 36–43, keys zone 48–72, pitch bend, CC 1 mod wheel and CC 64 footswitch.
- Default mapping: Pads 1–4 toggle stems; Pads 5–6 trigger samples; Pads 7–8 toggle 4/8-beat loops; Knobs 1–4 stem volume; Knob 5 low-pass; Knob 6 high-pass; Knob 7 rack intensity; Knob 8 loop length; Fader master volume; keys play the chromatic sampler; pitch bend ±2 semitones; mod wheel FX modulation; footswitch Play/Pause; transport CC 102–107 loop/rewind/forward/stop/play/record.
- **Visual mapping editor with MIDI Learn** for all 29 logical controls: choose any action, Learn the next physical control (12 s window), exact-channel overrides, conflict removal, Clear/reset. Keyboard Learn sets the 25-note zone base. Everything auto-saves and restores via `localStorage`.
- **Virtual Impact LX25+ surface** inside the app: 6 transport buttons, 8 pads, 25 keys, 8 knobs, fader, pitch bend, mod wheel and footswitch. It uses the same simulated MIDI routing as hardware, so Learn, profiles, monitor and actions can be tested without a controller.
- **Stuck-note protection**: 20 s timeout, 24-active-note cap with oldest-voice stealing, panic on blur/pagehide/visibility/disconnect/profile change, CC 120/121/123 handling, and a Panic button. Momentary controls (e.g. Vinyl Brake) are released on panic without retriggering toggle/trigger pads.
- **Chromatic sampler**: first captured sample pitched from C4, or a built-in three-oscillator synth; 12-voice polyphony, velocity, vibrato and smooth ±2 semitone pitch bend.

### Studio workflow additions
- **Redo** beside Undo, keyboard shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y), redo cleared by new history entries, and continuous MIDI knob/fader gestures grouped into one undo step (~450 ms).
- **Portable `.prs.json` project files** (Sessions → Project file): exports current remix state, loops, cues, pads, saved sessions, preferences and MIDI profiles/settings; import restores MIDI/preferences immediately and applies mixer/cues/loop/pads to the matching loaded track (demo can reload automatically). **Audio is not embedded** — re-import track audio on another device if needed. MIDI config can also be exported separately.
- Sessions, offline library, neural server, Spotify playback-only behavior, live recording and WAV export from v1.0 are preserved.
- Six-tab bottom bar (Remix, MIDI, Music, Spotify, Sessions, Guide) with compact landscape styling; built-in LX25+ setup notes in the MIDI tab.

### Tests, CI and releases
- Node unit tests for profiles, preset detection, pad/knob/fader/transport routing, Learn overrides/conflicts, keyboard zone, source display and StuckNoteGuard (`npm run test:midi`).
- Headless Chromium end-to-end suite (`npm run test:e2e`): runs the existing 5 browser DSP tests, launches the app, loads the 19.2 s demo, simulates pads/knobs/keyboard via the MIDI engine, verifies undo/redo buttons, Program Change profile switching, panic, sampler voices, the virtual-surface DOM, mapping editor persistence and Learn.
- Python API tests for the server (health, audio-only library listing, streaming, path-traversal protection, CORS, missing-Demucs error paths) without requiring PyTorch/Demucs.
- GitHub Actions **CI** runs unit/E2E/server tests and builds Linux AppImage/deb and Windows NSIS/portable artifacts. The **Release** workflow runs on main pushes, tags `v*` or manually, repeats the test/build matrix, and creates or updates the versioned GitHub Release (tag from the explicit tag ref or `v<package.json version>`).

## Downloads (from this release’s GitHub Release page)

| Platform | Files |
| --- | --- |
| Windows 11 x64 | `Pocket-Remix-Studio-Setup-2.0.0-x64.exe` (installer), `Pocket-Remix-Studio-Portable-2.0.0-x64.exe` |
| Linux x64 (Zorin/Ubuntu) | `Pocket-Remix-Studio-2.0.0-x86_64.AppImage`, `Pocket-Remix-Studio-2.0.0-amd64.deb` |
| iPhone 11 | Install the PWA from <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> via Safari → Share → Add to Home Screen (GitHub Pages, live verified 2026-12-18) |

Builds are **unsigned**; Windows SmartScreen may warn. The CI/release builds are produced on GitHub-hosted runners, and artifacts are linked from the GitHub Release when the release workflow succeeds. If a build fails, no desktop artifacts are published for that run.

## Verification and what is not yet verified

Automated checks in this release:

- Node MIDI unit tests (routing, detection, Learn, stuck-note guard).
- Browser E2E in headless Chromium (DSP tests + app launch with demo + MIDI simulation + undo/redo + mapping editor/Learn + sampler/panic + DOM checks + project export/import round-trip + reload persistence + mocked Web MIDI LX25+ detection, disconnect panic, reconnect and CC 120).
- Python server API tests without Demucs.
- Windows/Linux desktop builds in CI after tests pass (build and artifact upload passed for the v2.0.0 code in CI); Linux CI also runs an Xvfb Electron smoke test of the `prs://` protocol, preload bridge, IPC and renderer boot.

Not verified in this environment (please treat as pending until checked on your hardware):

- **No physical Nektar Impact LX25+ was tested.** The mapping follows Nektar’s official manual for pad notes and preset CCs; transport CC 102–107 is a community Ardour convention and may need Learn on your unit.
- Desktop binaries were not launched on the exact Ryzen 9 5950X / RTX 3060 Ti / 32 GB Windows 11 PC or Ryzen 7 2700 / RTX 2070 / 16 GB Zorin PC.
- Audible desktop/mobile audio, Voicemeeter/PipeWire/PulseAudio/ALSA routing, Electron Web MIDI permission with a real controller, and FUSE/AppImage behavior were not hand-checked.
- One-click Python prerequisite install and real Demucs CUDA separation on both GPUs (PyTorch/model weight downloads) were not executed here.
- iPhone 11 Safari regression for the new 6-tab layout/MIDI view and Web MIDI availability on iOS were not checked on-device in this round.
- Initial v1.0 caveats still apply to the PWA: live audible playback and live MediaRecorder takes need a visible foreground session, iOS suspends Web Audio when backgrounded, Bluetooth adds latency, and Spotify remains playback-only due to DRM/policy.

## Upgrade notes

- Desktop users: install over the previous app or use the portable exe; the app reads its UI from inside the package and stores MIDI profiles/settings and the server workspace in user data.
- PWA users: reload/reopen the installed app so the service worker (`pocket-remix-v3`) updates its cached app shell with the MIDI modules. If the old shell sticks, close and reopen the home-screen app or clear site data (this removes offline library/sessions, so export a project first if needed).
- Browser Web MIDI support is not guaranteed on every iPhone/Safari version. The desktop app is the fully wired MIDI environment; the virtual surface works everywhere the app runs.

## Files added or changed in this release

- New MIDI modules: `js/midi-profiles.js`, `js/midi-engine.js`, `js/midi-sampler.js`.
- Desktop shell: `desktop/main.js`, `desktop/preload.js`, `desktop/make-ico.mjs`, `package.json`, `js/desktop-bridge.js`.
- UI: `index.html`, `css/app.css`, `js/app.js`, `sw.js`.
- Server: `server/install_windows.ps1` gained `-NoPause`/non-interactive behavior for the desktop one-click installer.
- Tests: `tests/node/midi-profiles.test.mjs`, `tests/e2e/run-e2e.mjs`, `tests/server/test_server.py`.
- Workflows: `.github/workflows/ci.yml`, `.github/workflows/release.yml`.
- Docs: `docs/MIDI_GUIDE.md`, `docs/HARDWARE_COMPATIBILITY.md`, `docs/RELEASE_NOTES.md`, plus updates to README, status, testing and roadmap.
