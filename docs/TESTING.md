# Testing Pocket Remix Studio

## Automated browser tests

The repository includes a zero-build browser test page:

- Open `tests/index.html` on the **same HTTPS preview origin** as the app (for example `https://<preview-host>/tests/`).
- The page runs its tests on load and lists PASS/FAIL with error details. Tap **Run tests again** after changing the engine.

Covered automatically:

1. `clamp`, `fmtTime`, `fmtBytes` helpers.
2. BPM detector on generated 100 BPM and 128 BPM click tracks (tolerance ±2 BPM, phase within 120 ms).
3. Demo synthesizer produces four non-silent stereo stems at the expected 19.2 s duration and no peak above 1.
4. Instant DSP split on a generated stereo buffer returns four stems with the same frame count, and the four stems reconstruct the input within float tolerance.
5. FX rack constructs all ten effects and maps low-pass/bass-boost amounts to real AudioParams.

Limitations of the automated page:

- It uses `OfflineAudioContext`, so it runs even when the page is backgrounded and does not need an audio-output gesture.
- It does not verify audible speakers/headphones or Bluetooth latency.
- It does not sign in to Spotify or contact the optional Demucs server.

## Node MIDI unit tests (v2.0.0)

Run `npm install` once, then `npm run test:midi` (Node 20+; uses the built-in `node --test` runner). Covered in `tests/node/midi-profiles.test.mjs`:

- Built-in profiles and logical controls reference valid actions; default settings.
- Profile/settings normalization: action validation, override syntax, keyboard-zone clamping, controller preset fallback.
- LX25+ Preset 1/4/5 auto-detection from official knob/fader CCs, including ambiguous CC 84, CC 3 and CC 7 handling and Preset 2/3 non-detection.
- Pad Map 1 notes 36–43 → stem/sample/loop actions; keyboard zone 48–72 boundaries; keys outside zones unmapped.
- LX25+ knobs/fader for each preset; transport CC 102–107; pitch bend, CC 1 mod wheel, CC 64 footswitch; Universal MIDI pads/keyboard and Learn-only knobs.
- MIDI Learn: exact-channel overrides, conflict removal, keyboard zone Learn, pitch-bend Learn, invalid messages, Clear behavior.
- Source labels, virtual-control fallback to Preset 4, source-key parsing/formatting, `messageToSource` value normalization (`value01`) for CC/notes.
- Relative encoder modes: `decodeRelativeDelta` for centre-64, two’s-complement and sign-bit conventions across 0/1/63/64/65/127 and clamping; `ContinuousCcProcessor` relative accumulation seeded from the current action value, zero-delta suppression, top/bottom limit clamping, profile/action isolation, clear/forget helpers and callback-failure fallback.
- Soft takeover: waiting before pickup, exact/upward/downward crossing without a jump, engaged movement afterward, edge target 0, fader (`master.volume`) gating, unknown-target bypass, direct pass-through when disabled and state reset on clear.
- Profile normalization for `encoderMode` validation/defaults and `softTakeover`, including built-in defaults and per-profile persistence fields.
- MIDI Out helpers: settings normalization for `outputId`/`outputChannel`/`ledFeedback`/`clockOut`; clock interval clamping at 20–300 BPM and 24-PPQN constant; bytes for Note On/Off, CC, pitch bend, Song Position Pointer and realtime Start/Continue/Stop/Clock; MIDI text formatting; `buildFeedbackMessages` pad/knob/transport sets, channel clamping, custom pad notes/transport CC and the 8-knob limit.
- Project/scene actions: the `Project` action group is present; `project.nextSong`/`project.prevSong`, `project.song:0`–`7`, `scene.next`/`scene.prev` and `scene.launch:0`–`7` are defined in the right group, appear in the mapping dropdown HTML, are accepted by profile normalization and leave the default logical mappings unchanged.
- iOS bridge (`tests/node/ios-bridge.test.mjs`): bridge functions are no-ops without a native shell; `iosCanShare()` is false without a shell, true only when the native host exposes `shareFile`, and false again when the host has no `shareFile` or returns false; `iosShareBlob()` sends the filename, MIME type and chunked base64 data for a 7,000-byte WAV and the decoded bytes match the source; MIDI packet splitting handles split messages, running status, two-byte program/channel-pressure, real-time and SysEx bytes; the native Core MIDI shim lists Core MIDI inputs/outputs, forwards port sends, dispatches incoming messages, refreshes ports on hot-plug, and backs `MidiController` when Web MIDI is unavailable (LX25+ detection, pad action dispatch and MIDI Out LED feedback forwarding).
- Stem-cache helpers (`tests/node/cache-utils.test.mjs`): hash normalization and full/20-char/8-char prefix matching; reference detection by offline id, hash prefix and server path across saved sessions, project songs and the loaded track; reference descriptions with `+N more` truncation; merging offline audio with every matching server cache (including uppercase prefix matches) and server-only rows while leaving inputs unmutated; `cacheTargetFromRow` hash/path mapping; library/cache search matching by name, filename/path and hash prefix (case-insensitive); All/Offline only/Server only/Both/Referenced chip decisions and invalid-filter fallback; non-mutating largest-first sorting with alphabetical ties.
- StuckNoteGuard: expiry, oldest-note stealing over the active limit, note-off idempotence and panic.

The Node tests cannot test the real Web MIDI API or hardware; they cover the pure mapping/decision layer.

## Headless browser E2E (v2.0.0)

`npm run test:e2e` runs `tests/e2e/run-e2e.mjs`. It starts a local static server and drives Playwright Chromium headless (install once with `npx playwright install chromium`). Steps:

1. Open `/tests/index.html` and require the existing 5 browser DSP tests to pass.
2. Open `/index.html`, click **Launch Studio**, require the 19.2 s / 100 BPM demo to load, the MidiSampler to exist and the LX25+ Studio profile to be active.
3. Simulate virtual Pad 1 through the MIDI engine (`simulateControl`) and confirm the Vocals mute toggles.
4. Click **Undo** and **Redo** and confirm the state returns, including button enabled states.
5. Dispatch an `input` event on the virtual Knob 1, confirm auto-detection maps it through the LX25+ Preset 4 knob path and sets the Vocals fader to the normalized CC value.
6. Trigger and release a simulated keyboard note and confirm sampler voice count goes 1 → 0.
7. Send a simulated Program Change and confirm profile switch to LX25+ Live Remix; trigger a note, call Panic and confirm voices are released.
8. Open the MIDI tab and verify DOM counts: 8 pads, 25 keys, 8 knobs, 6 transport buttons, 29 mapping rows, 29 Learn buttons, 4 built-in profiles.
9. Click virtual Pad 2 and confirm Drums mute toggles.
10. Change Pad 8’s action in the mapping editor and confirm it is saved to `localStorage`.
11. Arm Learn on Pad 3, send CC 33 on channel 2, confirm the learned override, Clear it.
12. Trigger a simulated key and confirm the virtual keyboard highlights the active key; fail on any page error.
13. Portable project round-trip: export the current project, mutate faders/EQ/quantize/MIDI mapping, import it and confirm faders/EQ/quantize/Pad 8 mapping restore; verify the `.prs.json` marker is version 3, includes MIDI profiles, has a demo track reference and no audio field. In the non-native page the Project file button stays **Export Project**, clicking it downloads a real `.prs.json` (Playwright download; version 3 with 2 project songs), and `window.prsNative.shareFile` is not required.
14. Multi-song projects + scene chains (demo tracks): capture two named scenes with different fader/EQ/quantize/cue/pad-label/bank/target values; build a two-song project whose second song carries distinct state, two scenes and test `stemCache` hints; import it and verify the active song’s mix/cues/pads/bank/target, the 2-row song list, 2-row scene list and project pill; click a scene row to launch it and confirm state + `activeScene`; map Pad 8 to `scene.next`, simulate it, confirm the next scene launches, then restore Pad 8; map Pad 7 to `project.nextSong`, simulate it, confirm the wrap to Song A and its state/scenes, then restore Pad 7; click the Song B and Song A Load buttons and confirm each song’s saved state/scenes return; export and verify version 3 with 2 songs × 2 scenes, active Song A and Song B’s `stemCache` hints; reload and confirm the live project (2 songs, names, 2 scenes each, active song, `stemCache`) restores from `localStorage`.
15. Reload the app and confirm the edited Pad 8 action and active profile restored from `localStorage`.
16. Second page with a mocked `navigator.requestMIDIAccess` presenting a fake “Impact LX25+” input: confirm LX25+ detection/selection, hardware-path pad 1 note 36 toggles Vocals mute, keyboard note 60 starts a sampler voice and registers in the stuck-note guard, disconnect triggers panic (connected false, active notes 0, voices 0), reconnect returns to connected with the LX25+ still selected, and CC 120 (All Sound Off) releases a held note/voice. On the same mock input, with soft takeover enabled on the profile: the fader CC (CC 3 → master volume) and Knob 1 (CC 89 → Vocals volume) wait before pickup, keep the current value on pickup, and move afterward; relative offset/two’s-complement/sign-bit CCs step the accumulator from its current-value seed with zero-step suppression; the virtual knob still applies absolute values; and encoder mode/soft takeover are saved to `localStorage`.
17. In the main page, selecting **Relative · centre 64** and checking **Soft takeover** in the MIDI view persists both to the active profile; the project export/import round-trip and page reload restore them along with Pad 8’s action.
18. Main page: the MIDI Out selector, 16-channel feedback selector, LED feedback and clock-out switches and MIDI OUT log exist; selecting **Simulated (record only)** and channel 5 saves the settings, records simulated delivered LED feedback in the outbox and renders rows in the MIDI OUT log; project export/import and reload restore `outputId`/`outputChannel`/`ledFeedback`/`clockOut`.
19. Mock page with a fake “Impact LX25+ Out” MIDI output: with LED feedback on and hardware preset 4, refreshing feedback sends Note On 36 velocity 127 (muted Vocals) and Note On 37 velocity 0 on channel 3, CC 89 value 64 for Knob 1, and transport CC 106 0; toggling simulated play state sends CC 106 127 then 0; enabling clock-out sends Start 0xFA, at least two 0xF8 clock ticks in 110 ms and Stop 0xFC; starting at 5 s sends SPP [0xF2, 40, 0] and Continue 0xFB; Panic while a LED note and clock are active sends Note Off [0x82, 36, 0], CC 123/120/64 value 0, pitch-bend centre [0xE2, 0, 64] and Stop 0xFC, leaving 0 active output notes and clock stopped; the simulated output records Start/clock/Stop as simulated/delivered without adding bytes to the fake physical output.
20. Mocked native iOS shell page: inject fake `window.prsNative`/`window.prsNativeMidi` and force `navigator.requestMIDIAccess` to reject; confirm boot auto-inits the MIDI fallback with Core MIDI, the LX25+ input auto-connects, Core MIDI port list and shell status text are shown. Feed a Core MIDI packet through the fake native input and confirm the pad action toggles Vocals mute/monitor; select the fake Core MIDI output and confirm LED feedback bytes reach it. Check the initial Now Playing payload has title/duration/active/playing; invoke the registered remote handler for Play, seek 5 s and Pause and confirm the engine and Now Playing state follow. Confirm the native bridge reports Share and the Project file button reads **Share Project**; click it and confirm `shareFile` receives a `pocket-remix-*.prs.json` payload with `application/json` MIME whose base64 decodes to `.prs.json` v3, with no download hint queued. Click **Export WAV** in Sessions, wait for the bounce, confirm the Latest take button reads **Share audio file**, click it and confirm `shareFile` receives a `pocket-remix-*-mix-*.wav` payload with `audio/wav` MIME, a RIFF/WAVE header and the full size, with no download hint queued.
21. Mocked stem-cache page: seed `localStorage` with a mock server URL, three offline library items, a saved session and a live project, and stub `fetch`/`confirm` for `http://mock.prs`. Confirm the Music → Stem cache panel merges offline+server rows by full hash and by legacy 20-char prefix, keeps unmatched server entries as their own rows, shows correct offline/server/total sizes and labels, and renders reference notes naming the saved session and project song. Confirm the search fields exist above all three lists and the mocked server library shows `Morning Take`/`Night Drive`; filter the Offline Library by name, hash prefix and a no-match query (checking `N of M` counts and the empty note) then clear it; filter the Server Music Library by filename and folder path then clear it; search the Stem cache by song name, full hash prefix, legacy prefix, server filename and a no-match query while the summary sizes stay unchanged; click **Offline only**, **Server only**, **Both**, **Referenced** and **All** while checking visible rows, counts, active chip and `aria-pressed`; combine **Referenced** with a search; toggle **Largest first** to confirm `Legacy Song → Shared Song → Offline Only → Server Only` order and toggle back to alphabetical. Click **Clear all cached stems** and cancel: confirm the warning names the project song and mentions kept hash links, and that no request or deletion occurs. Delete the Shared Song row: confirm the warning names the saved session and both sizes, calls `DELETE /api/cache/<id>`, removes its offline metadata and matching server cache while leaving other entries, updates the summary, and keeps the session/project/exported `.prs.json` `stemCache` hash links. Click **Clear all cached stems** and accept: confirm `DELETE /api/cache`, emptied offline metadata/server cache/rows, the empty-state note and a kept project `stemCache` hash.

22. Installable PWA + offline page: load the app in Chromium with service workers allowed; confirm the manifest link returns standalone app metadata, the Apple touch icon is present, the real service worker becomes active/claims the page and its cache contains the page, manifest, CSS, JS modules, worklets and 180/192/512 icons. Set the context offline, reload from the service-worker cache, confirm the app boots and launch the 19.2 s / 100 BPM demo with `navigator.onLine === false`.

Not covered by E2E: audible sound, physical MIDI ports/hot-plug, actual controller LED behaviour, hardware clock jitter, macOS/Windows Electron launch, IndexedDB persistence, importing a `.prs.json` file through the file picker, project import onto a *different* loaded track (pending-project path) and switching project songs that need real Offline Library/server audio (the E2E multi-song test uses demo-track references, so it exercises state/scene switching and `stemCache` preservation, not re-decoding audio files), and the server manager IPC. The stem-cache E2E page mocks the server cache, server library and offline metadata: it does not write real IndexedDB blobs, run Demucs, read real server-library files or delete real stems on a PC. The native iOS shell E2E page uses a mocked host: it does not exercise WKWebView, AVAudioSession background/lock-screen playback, real Now Playing/Lock Screen controls, WKDownload/Files saving, native alert panels or Core MIDI hardware. Its Share sheet checks use a fake `shareFile` callback: they do not exercise chunk message delivery, temporary-file writing, `UIActivityViewController` presentation, iPad popover anchoring or the system share sheet itself. The PWA offline step uses headless Chromium on a local `127.0.0.1` static server: it does not exercise Safari's Add to Home Screen sheet, a standalone Home Screen launch or iOS storage limits; physical iPhone 11 installation remains a manual check in [INSTALL_IPHONE.md](INSTALL_IPHONE.md).

## Python server API tests (v2.0.0)

`python -m pytest tests/server -q` with `fastapi`, `uvicorn[standard]`, `python-multipart`, `httpx` and `pytest` installed (no PyTorch/Demucs needed). Covers:

- `/api/health` service identity, model, Demucs availability status and error string when Demucs is absent.
- `/api/library` lists only allowed audio extensions (nested folders included; `.txt` excluded).
- `/api/library/track` streams file bytes, exposes `Accept-Ranges: bytes` and an audio MIME type; nested paths work.
- Path traversal (`../outside.mp3`) returns 403, absolute paths are rejected, missing files 404, empty path 400.
- Unknown job / unknown stem endpoints return 404 JSON errors.
- CORS header for a foreign Origin.
- When Demucs is missing: `/api/separate` and `/api/separate-library` return 503 with a clear Demucs message. When Demucs is available (optional local run), traversal returns 403 and a fake upload returns 202/200.
- Stem cache: pre-seeded completed cache folders are loaded at startup; `GET /api/cache` reports `cache_dir`, `count`, `total_bytes`, per-entry `hash`/`hash_prefix`/`cache_bytes`/per-stem `stem_bytes`/`library_path`, includes legacy entries whose prefix comes from the job-id, and job responses expose the same hints while cached stems remain downloadable. `DELETE /api/cache/{id}` rejects invalid ids (400) and missing entries (404), removes the cache folder and in-memory job, reports `freed_bytes`, and a repeat delete returns 404. `DELETE /api/cache` removes remaining cached folders/jobs, reports `removed`/`freed_bytes`, and leaves the cache listing empty.

The lifespan worker task cancellation bug found by these tests (`contextlib.suppress(Exception)` did not catch `asyncio.CancelledError` on shutdown) was fixed in `server/main.py`.

## CI and desktop build checks

`.github/workflows/ci.yml` runs on pushes to `main`, pull requests and manual dispatch:

1. `npm install`, `npm run test:midi`, Playwright Chromium install, `npm run test:e2e`.
2. Python server API tests.
3. After both pass: the Linux job installs Xvfb/Electron runtime libraries and runs an Electron smoke test (`xvfb-run -a env PRS_SMOKE=1 npx electron --no-sandbox .`). The smoke test waits for `window.pocketRemixStudio.midi` and the `window.prsDesktop` preload bridge, calls the `getInfo` and `getServerStatus` IPC handlers, and fetches `prs://app/sw.js` and `prs://app/css/app.css`; it exits non-zero on failure. This catches `desktop/main.js`/preload/protocol boot errors that packaging alone would miss. The job then builds the AppImage + deb. The Windows job builds the NSIS installer + portable exe. Both upload artifacts.
4. The `ios-shell-build` job on `macos-latest` compiles the SwiftUI/WKWebView target for the iOS Simulator with `xcodebuild -project ios/PocketRemixStudio.xcodeproj -scheme PocketRemixStudio -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO`. This is a compile/link check only; it does not run the app, sign it or produce an IPA.

`.github/workflows/release.yml` runs on pushes to `main`, tags `v*` and manual dispatch. It runs the Node unit tests, browser E2E suite and server API tests first, then builds Linux and Windows packages with `--publish never` (so electron-builder does not look for a GitHub token during the build). Its publish job then creates or updates the GitHub Release for the tag: an explicit `v*` tag name is used when present, otherwise `v<package.json version>` (for v2.0.0 this creates the `v2.0.0` tag pointing at the workflow commit). The release includes the `.exe`, `.AppImage` and `.deb` files. CI/release build success proves packaging/linking and (in CI) that the shell serves the app and boots the renderer, **not** audible playback, Windows SmartScreen, FUSE, target-PC performance or physical MIDI. Check the Actions run and the Release page for the latest results.

`.github/workflows/publish-public-pwa.yml` (optional automation) runs on pushes to `main` that change PWA files and on manual dispatch. It always stages the public files with `node scripts/sync-public-pwa.mjs public-stage` (validating every local `index.html` and `sw.js` reference); when the `PUBLIC_PAGES_TOKEN` repository secret is present it ensures the public repository, force-pushes a single fresh commit to `main` of `jkillagen42-cell/pocket-remix-studio-app`, and confirms Pages settings/HTTPS. Without the secret it skips publishing with a notice instead of failing. The public repository was created and seeded with the connected GitHub integration, and `.github/workflows/pages.yml` in the public repository deploys the static files on every push to its `main`; GitHub Pages' source was set once to **GitHub Actions** in the public repository settings. The public site is <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> — live checked 2026-12-18: HTTPS, title **Pocket Remix Studio**, no sign-in or other host, Launch Studio runs the Neon Nights demo, the manifest, 192/512/180 PNG icons and all 24 app-shell entries return 200; the inspecting browser had no Service Worker API, so registration/activation still needs Safari. Hosting details and manual fallbacks are in [PUBLIC_HOSTING.md](PUBLIC_HOSTING.md).

## Desktop manual checklist (v2.0.0 — still needed on the target PCs)

Windows 11 (Ryzen 9 5950X / RTX 3060 Ti / 32 GB):

1. Run the NSIS installer and the portable exe; confirm the app opens to the studio and SmartScreen behavior is understood (unsigned).
2. Click Launch Studio; demo loads at 100 BPM/19.2 s. Press Play and confirm audible output and advancing meters.
3. Open Windows Sound settings from **MIDI → Desktop & audio → Open Sound Settings**.
4. Set up Voicemeeter routing (or default device) and confirm audio reaches the intended output; note latency.
5. With the LX25+ connected, confirm it appears in **MIDI input**, enable MIDI, test pads/knobs/fader/keys/pitch bend/mod/footswitch and Learn each transport button if needed.
6. Install Python 3.11 64-bit and FFmpeg; run **Install Server Prerequisites** and watch the log. Then **Start Local Server**; confirm `http://127.0.0.1:8000/api/health` reports CUDA and `demucs_available: true`; import a song in Neural mode and confirm stems are produced.
7. Stop the server, confirm UI updates; relaunch the app and confirm MIDI profiles/settings persisted.
8. Confirm fullscreen toggle and Close behavior (server process stops with the app).

Zorin/Ubuntu (Ryzen 7 2700 / RTX 2070 / 16 GB):

1. Run the AppImage (`chmod +x`, note any FUSE prompt) and install the `.deb`; confirm the app opens.
2. Repeat audible demo playback, **Open Sound Settings** (pavucontrol/pwvucontrol/GNOME/KDE), and PipeWire/PulseAudio routing checks.
3. Connect the LX25+; check ALSA/PipeWire MIDI visibility in **MIDI input**, then repeat pad/knob/fader/key/Learn checks.
4. Install Python 3.11 + `python3-venv` + FFmpeg; run the one-click prerequisite installer, start the local server, confirm CUDA health and a real Demucs separation.
5. Check profile/settings persistence, server stop on app quit, and that the app stays audible when backgrounded.

## Native iOS shell checklist (v2.4.0, updated v2.7.0 — needs a Mac, Xcode and an iPhone)

The shell lives in `ios/PocketRemixStudio.xcodeproj`; see [ios/README.md](../ios/README.md). Open it in Xcode, set a signing team for a device, and run. Then check:

1. The app launches to the studio UI and **Launch Studio** loads the demo (the bundled web files are served from `prs://app/index.html`; no network is needed for this).
2. Start playback, lock the iPhone and wait at least 30 seconds: audio should continue in the background. Confirm stems/loops are still audible; note any JS-timer throttling effects on loops or MIDI clock.
3. On the Lock Screen and in Control Centre: the track title, source line, elapsed time and duration appear; Play, Pause, Toggle, Stop and scrubbing control the engine; the elapsed time follows the tempo rate.
4. Trigger an interruption (phone call/Siri) while playing: playback pauses, then resumes when iOS hands back the session (`shouldResume`), with the transport UI and Now Playing state in agreement.
5. Record a live take, export WAV, export the project and export MIDI config from Sessions; confirm each file appears in **Files → On My iPhone → Pocket Remix → Exports** with the expected name and opens/plays.
6. In Sessions confirm the Latest take button reads **Share audio file** and the Project file button reads **Share Project** when the native shell is present. Tap each and confirm the system Share sheet opens with the correct file name/content (try Save to Files or AirDrop) for a live take, a WAV bounce and a `.prs.json` project; cancel once and share again. Also confirm the PWA in Safari still shows **Download audio file** / **Export Project** and downloads instead of showing a Share sheet.
7. Connect the LX25+ over the USB camera adapter and open MIDI: if Web MIDI is insufficient, confirm the status says native Core MIDI and the LX25+ input is detected. Test pads/knobs/fader/keys/pitch bend/mod/footswitch, Learn, profile switching, MIDI Out feedback/LED/clock, and unplug/reconnect panic.
8. Confirm the `prs.json` file picker and audio file picker work (`<input type=file>` in WKWebView), and that JavaScript prompt/confirm dialogs appear natively when saving a session, naming a scene or deleting items.
9. With the PC server running, enter its URL in Music and check local-network permission (LAN HTTP) or HTTPS access; load a server-library track.

## Project file and MIDI Learn/manual checks (PWA and desktop)

1. MIDI → mapping editor: change an action; reload the app; confirm it restored.
2. Learn a pad CC or knob; confirm it overrides the default and survives reload; Clear restores the default. Learn the keyboard zone from a key.
3. Switch profiles; test Program Change switching with a controller (or simulate via the virtual surface).
4. Export Project in Sessions; clear site data or use another browser profile; import the file; confirm MIDI profiles/preferences restore immediately, demo project reloads (accept prompt/auto), and mix/loop/cues/pads restore. Confirm the toast explains that audio is not embedded.
5. Export WAV/session and re-import the project on a device with the original offline track; confirm pending project settings apply after loading that track.
6. Panic button and unplugging the controller mid-note: confirm no stuck sampler voices, Vinyl Brake released and stems not toggled twice.

## Manual iPhone checks

Use Safari or the Home Screen app with the screen on:

1. Tap **Launch Studio** once. Demo `Neon Nights (Original Demo)` should load at 100 BPM and 0:19.
2. Tap **Play**. The time display should advance, meters should move, and you should hear the remix. If a notice says Web Audio is suspended, leave Safari open and tap Play again.
3. Move Vocals and Drums faders; confirm levels and meters change without clicks/dropouts.
4. Tap **Vocal Isolate** then **Vocal Isolate** again; confirm the previous mute/solo state returns.
5. Tap **1 BEAT LOOP**. The pad should light and the loop should jump on the next beat. Tap it again to clear.
6. Tap **Reverse**, play briefly, then toggle it off.
7. In Advanced mode: set Tempo 110% and Pitch +2 st; BPM should show 110 and the key should stay close to the original. Restore 100% / 0 st.
8. Switch the FX target to Vocals, raise Reverb, then apply a factory preset and Undo.
9. Tap **Samples → Capture 1 Beat → a sample pad**, then tap the filled pad to trigger.
10. Record a 20-second live take with the screen on, stop, play it in Sessions, and download it. Confirm the file opens in Files.
11. Export WAV, confirm the Sessions download, and play the WAV in Files. Confirm the file is around 19 s when the demo is loaded.
12. Import from **Music → Choose Audio Files**: try MP3, WAV, M4A/AAC and FLAC. Confirm decode or receive a clear unsupported-format error.
13. Reload the app, open Music → Offline Library and Load the imported track.
14. Save a session, change the mixer, reload the saved session, and confirm mixer/FX/loop/cue state returns.
15. With the local server: check `/api/health` from the iPhone, load a server-library track, then use **Preprocess** and confirm a second load is a cache hit.
16. Free install/offline check: open the permanent HTTPS link <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> in Safari, tap **Share → Add to Home Screen**, launch **Pocket Remix** from the icon, turn on Airplane Mode and relaunch. Confirm the demo, Instant split, recording, WAV export, Offline Library and saved sessions work with no network. Confirm no sign-in, FreeMilk hosting, Apple Developer account, Mac, subscription, cloud processing or paid API is needed; Demucs is optional on your own PC and Spotify is optional. See [INSTALL_IPHONE.md](INSTALL_IPHONE.md) and [PUBLIC_HOSTING.md](PUBLIC_HOSTING.md).

## Verified automated run (v1.0 PWA + v2.0.0 expansion)

The browser test page was run in the iPhone WebKit preview for v1.0: **all 5 tests passed**. In v2.0.0 CI, the same 5 tests pass in headless Chromium, followed by the app/MIDI E2E flow, the Node MIDI unit tests and the Python server tests. Desktop build results are recorded in the Actions run for the commit; see `docs/RELEASE_NOTES.md` and `docs/HARDWARE_COMPATIBILITY.md` for what these automated runs do **not** prove (physical LX25+, audible desktop audio, target-PC runs, real Demucs CUDA, Spotify login/signing).

- Helpers: `clamp`, `fmtTime`, `fmtBytes` passed.
- BPM detector: 100 BPM clicks → **100.2 BPM** at offset **0.200 s**; 128 BPM clicks → **127.8 BPM** at offset **0.190 s**.
- Demo synth: four 19.2 s stereo stems generated; every stem non-silent; peaks ≤ 1.
- Instant DSP split: four stems sum back to the mix with maximum error **2.26e-8**.
- FX rack: all ten effects built; 50% Low-pass mapped to **2,191 Hz**; 50% Bass Boost mapped to **+9.0 dB**; bitcrusher fallback curve present.

The v2.0.0 E2E flow (headless Chromium) additionally confirmed: launch with demo (100 BPM, 19.2 s), virtual Pad 1 stem mute toggle, Undo/Redo button state/restoration, virtual Knob 1 LX25+ Preset 4 auto-detection and normalized vocal volume, sampler voice create/release, Program Change profile switch, Panic voice release, 6-tab MIDI view DOM counts (8 pads / 25 keys / 8 knobs / 6 transport / 29 mapping rows / 29 Learn buttons / 4 profiles), virtual Pad 2 mute toggle, mapping-editor action persisted to `localStorage`, Learn override `cc:33@2` then Clear, active-key highlighting, project export/import round-trip (faders, EQ, quantize, Pad 8 mapping) and reload persistence. A mocked Web MIDI page confirmed LX25+ detection, hardware-path pad/note routing, disconnect panic, reconnect and CC 120 All Sound Off. The MIDI unit tests confirmed routing/preset/Learn/guard logic. The server tests confirmed health/library/traversal/CORS/503 paths and the shutdown fix. These are automated/harness checks, not hardware tests.

**v2.2.0 MIDI Out feedback and LED control:** Node tests cover output settings normalization, raw MIDI byte builders, text formatting, clock interval math and feedback message sets. Chromium E2E covers the new UI/settings persistence and simulated output path, plus the mock hardware output for pad/knob/transport LED messages, physical clock Start/ticks/Stop, SPP+Continue, panic-safe note-offs/CC cleanup/clock stop and simulated-output isolation. Physical controller LED/clock behaviour is still unverified.

**v2.3.0 multi-song projects and scene chains:** the Node suite checks the Project action group and all 22 project/scene actions (grouping, dropdown HTML, profile normalization, unchanged defaults). The Chromium E2E covers scene capture, a two-song project with two scenes per song plus `stemCache` hints, scene launches from the UI and mapped `scene.next`, song switching with mapped `project.nextSong`, song loads back through the UI rows, `.prs.json` v3 export checks and the live project + scene chains after a page reload. The demo track is used for both songs, so real Offline Library/server audio switching and non-demo track reloads remain manual checks.

**v2.4.0 native iOS shell:** Node tests cover the optional bridge no-op path, MIDI packet splitting and the Core MIDI shim backing `MidiController` (port listing, hot-plug state change, incoming pad routing and outgoing LED feedback). Chromium E2E adds a mocked native-shell page covering Core MIDI fallback, Now Playing metadata, remote Play/seek/Pause commands and the Files export filename hint. CI compiles the Swift target for the iOS Simulator. The Swift app itself, AVAudioSession background/Lock Screen behaviour, WKDownload/Files saving and physical Core MIDI hardware still need the manual checklist above; no Mac/Xcode/iPhone run was available here.

**v2.5.0 stem cache management and cleanup:** Node tests cover the pure hash/prefix/reference/merge helpers. Python server tests seed completed cache folders and cover `/api/cache` sizes/hashes/prefixes, single delete, invalid/missing ids, job lookup after delete and clear-all. Chromium E2E adds a mocked stem-cache page covering merged offline+server rows, summary sizes, cancel/no-op, reference warnings, row Delete (offline + server), Clear all and preserved session/project/exported `stemCache` hash links. The real Demucs cache population/cleanup on the RTX 3060 Ti / RTX 2070 PCs and the browser reload of a deleted Offline Library entry remain manual checks.

**v2.6.0 library and cache search/filters:** Node tests cover search query normalization, case-insensitive substring matching across names/filenames/paths and full/prefix hashes, all five cache filter chips, invalid-filter fallback, largest-first sorting with alphabetical ties and input immutability. Chromium E2E adds live search flows for the Offline Library, Server Music Library and Stem cache (including hash-prefix, filename/path and empty-state checks), all filter chips, combined search + filter, largest-first toggling and resetting back to the default view before the cleanup checks. Search/filter/sort state is in-memory and resets on reload; real server files, iPhone keyboard/VoiceOver entry and real PC caches remain manual checks.

**v2.7.0 native iOS Share sheet:** Node tests cover `iosCanShare()` with no shell/with `shareFile`/without `shareFile`/host returning false and `iosShareBlob()` chunked base64 payload round-trip (filename, MIME type and 7,000 decoded WAV bytes). Chromium E2E covers the mocked native shell: **Share Project** label, a `.prs.json` v3 payload decoded from the shared base64 and no download hint, plus a WAV bounce export → **Share audio file** with a RIFF/WAVE header, full size and no download hint; the non-native page keeps **Export Project** and downloads a real `.prs.json`. CI compiles the Swift target for the iOS Simulator. The real `UIActivityViewController`, temp-file write, large-file chunk message delivery, iPad popover and live MediaRecorder take sharing remain manual checks.

**Live input prototype (2026-12-18):** Node `live-input.test.mjs` covers iPhone capability notes, interleaved s16le PCM16 decoding, hello validation, the 120 ms lead / 600 ms backlog drop scheduling and https→wss conversion with mixed-content errors. Python `test_live_input.py` covers backend capabilities, the 7.8 s / 25% chunk plan (hop 5.85 s, RTF < 0.75), deterministic test tone, `/api/live/sources` and the WebSocket hello + two 19,200-byte blocks, without PyTorch/Demucs or audio devices. Not exercised here: `getUserMedia` permission, audible monitoring, real WASAPI/Voicemeeter/PipeWire capture and `server/bench_live.py` RTF/VRAM on the RTX PCs; see [LIVE_INPUT_RESEARCH.md](LIVE_INPUT_RESEARCH.md).

**v2.7.0 installable PWA + free iPhone use:** Node `pwa.test.mjs` covers the standalone manifest, real 180/192/512 PNG icon dimensions, every service-worker `APP_SHELL` file and the complete ES-module import graph, plus the install/activate/fetch cache handlers. Chromium E2E 7/7 registers the real service worker, confirms its cache holds the page, manifest, CSS, JS modules, worklets and icons, then reloads with the network disabled and launches the 19.2 s / 100 BPM demo offline. The WAV Share header check was corrected to read the four-byte `WAVE` tag so the 7/7 suite completes. The free install steps, the live GitHub Pages route and the optional native iOS shell's FreeMilk iOS Builds costs/signing findings ($0 build/preview; Apple Developer Program $99/year for TestFlight/App Store/OTA; free Personal Team via Xcode needs a Mac and 7-day expiry) are documented with sources in [INSTALL_IPHONE.md](INSTALL_IPHONE.md) and [PUBLIC_HOSTING.md](PUBLIC_HOSTING.md). The live HTTPS site (checked 2026-12-18) loads with title **Pocket Remix Studio** and no sign-in or other host, and Launch Studio runs the Neon Nights demo; the standalone manifest, real 192×512×180 PNG icons and every one of the 24 app-shell entries return 200. The inspecting browser exposed no Service Worker API, so service-worker registration/activation, the populated cache, Safari's Add to Home Screen install and the Home Screen offline launch on a physical iPhone 11 still need the manual check above.

**v2.1.0 relative encoders and soft takeover:** the Node suite adds relative-mode decoding, accumulator seeding/limits/isolation, soft-takeover waiting/pickup/move, fader gating and normalization tests. The Chromium E2E adds the per-profile encoder-mode/soft-takeover controls (4 modes, persistence), mock hardware-path soft takeover on the fader and Knob 1, all three relative modes, zero-step suppression, virtual-knob absolute bypass, and project/reload restoration of the new profile settings. This is harness testing; physical endless-encoder hardware behavior is still unverified.

## Verified results (initial release)

| Check | Result |
| --- | --- |
| Launch, worklet load, demo build | Pass — 19.2 s, 100 BPM, key lock active. |
| Tempo 110% + pitch +2 | Pass — engine tempo 1.1, BPM 110, pitch ratio expected. |
| Reverb per target + preset + Undo | Pass. |
| Loop pad on/off | Pass — 0.6 s loop at 100 BPM, UI highlight cleared on second tap. |
| Hold-loop scheduling | Pass — 1/16 beat at 133.6 BPM = 56 ms; exit scheduled without loop. |
| Sample capture | Pass — 28,800 frames at 48 kHz. |
| Session save | Pass — JSON state stored and listed. |
| WAV bounce | Pass — 19.2 s, 3,686,444 bytes, RIFF/WAVE, ~1–2 s. |
| Offline import + reload | Pass — 3.6 MB WAV, Instant split, IndexedDB save, offline reload 308 ms. |
| BPM click tracks | Pass — 89.8, 100.1/100.2, 127.8, 139.8 for 90/100/128/140 across runs. |
| Automated browser test page | Pass — 5 of 5 tests, including stem-sum error 2.26e-8. |
| Syncopated demo re-import BPM | Heuristic miss — 133.6 for a 100 BPM demo; manual Tap/Edit required. |
| Audible real-time playback in automated preview | Not confirmed — WebKit kept AudioContext suspended in the automation session. |
| Live MediaRecorder chunks in automated preview | Not confirmed — same suspended context; WAV export verified. |
| Demucs server on RTX 3060 Ti/2070 | Not run on the user's PCs. |
| Spotify real login/playback | Not run without the user's Client ID/Premium. |

## Server test checklist (when a PC is available)

1. Run `install_windows.ps1` (PowerShell) or `install_linux.sh`, then start with the matching run script; or in the desktop app use **MIDI → Desktop & audio → Install Server Prerequisites**, then **Start Local Server** (the Windows script accepts `-NoPause` for non-interactive installs).
2. Open `http://127.0.0.1:8000/api/health` on the PC. Confirm `status: ok`, `demucs_available: true`, `cuda: true`, GPU name and model.
3. POST a small WAV to `/api/separate`. Poll `/api/jobs/{id}` until done. Download all four stems and confirm WAV headers/audio.
4. Repeat the same file. Confirm the job ID is unchanged and status is done immediately (cache hit).
5. Put a WAV in `PRS_MUSIC_DIR`, confirm `/api/library`, stream `/api/library/track?path=...`, and POST `/api/separate-library`.
6. Force an OOM (very large segment) and confirm the server retries with a smaller segment and then CPU.
7. Stop and restart the server; confirm completed cache entries load and serve immediately.
8. Open Music → Stem cache; confirm the server list shows real sizes and the cache folder. Load a server-library track, preprocess it, confirm it appears/merges with its offline entry, then use row **Delete** and confirm the cache folder disappears and the original file is untouched. Repeat with **Clear all cached stems**. Confirm the reference warning appears when a saved session/project points at the song, and that the saved session still keeps its hash link afterwards.
9. From the iPhone preview, use the HTTPS Tailscale/Cloudflare URL and confirm no mixed-content error.

## Test data safety

- `.gitignore` excludes `server/.venv`, `server/data`, `server/Music`, caches and `__pycache__`.
- No test audio, tokens, API keys or credentials are committed.

## Clone Hero bridge tests (v2.8.0)

- `npm run test:midi` runs all Node tests, including `tests/node/clone-hero-bridge.test.mjs` (channel mapping, combined mix, routing guard, manual sync start, latency, transport report, stale-load cancellation, SSE updates, token header usage), `tests/node/ghost-reconnect.test.mjs` (Backstage session restart rediscovery, no overlapping attempts, stop once connected) and the 5-profile MIDI checks.
- `npm run test:e2e` runs both Playwright suites: `tests/e2e/run-e2e.mjs` (standalone app) and `tests/e2e/clone-hero-e2e.mjs` (mock `ghost/v1` server with token auth, OPTIONS preflight, SSE performance events, real WAV stems, combined mix chart, routing protection, latency nudges, mute/solo/FX and the LX25+ Clone Hero profile).
- On a machine that already has a compatible Chromium, set `PRS_CHROMIUM_PATH` to its executable to skip the Playwright browser download.
- Physical checks (real Backstage session, real `.sng` charts, Clone Hero export and Nektar LX25+ hardware) still need the target PC.
