# Pocket Remix Studio — native iOS shell

A SwiftUI + `WKWebView` iPhone shell around the existing PWA. It adds the five native capabilities the web app cannot provide on its own:

- **Background audio** — `AVAudioSession` `.playback` category, the `audio` background mode, session activation while the transport is playing, and interruption handling that pauses the web engine and resumes when iOS says `shouldResume`.
- **Files sharing for takes/exports** — downloads from the web app are handled by `WKDownload` and saved under **Files → On My iPhone → Pocket Remix → Exports**. `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace` expose the folder in the Files app. The web app passes the intended filename before downloading so WAV takes, WAV exports, project files and MIDI config files keep their names.
- **Native Share sheet** — the shell bridge accepts WAV takes, WAV bounces and `.prs.json` project files from Sessions via `window.prsNative.shareFile`. `js/ios-bridge.js` base64-encodes the blob, `PRSNativeBridge.js` sends 384K-character `shareBegin`/`shareChunk`/`shareEnd` messages, `NativeBridge.swift` reassembles a sanitized temp file under the app’s temporary `Pocket Remix Share` folder, and `WebAppHost.swift` presents `UIActivityViewController` from the top view controller (anchored for iPad popover). The Sessions buttons read **Share audio file** / **Share Project** only when the native bridge reports sharing; the PWA and desktop keep **Download audio file** / **Export Project** and the existing download behavior.
- **Now Playing integration** — track title, source/artist, duration, elapsed time, playback rate and play/pause state in the Lock Screen/Control Centre. Remote commands (Play, Pause, Toggle, Stop and scrub/seek) control the same web audio engine.
- **Native Core MIDI fallback** — the shell exposes Core MIDI inputs and outputs to the existing MIDI engine through a Web MIDI-like shim. If Web MIDI is missing, rejected, or lists no ports while Core MIDI sees hardware, the MIDI tab uses Core MIDI automatically. Profiles, Learn, the virtual LX25+ surface, MIDI Out feedback, LED control and clock output keep the same routing logic.

The app serves the bundled web files from `prs://app/index.html` with a `WKURLSchemeHandler`. The web assets are **not duplicated**: the Xcode project references the repository root (`index.html`, `css/`, `js/`, `icons/`, `manifest.webmanifest`, `sw.js`) so every change to the PWA is picked up the next time the iOS app is built.

## Requirements

- macOS with Xcode 15 or newer (the project uses `WKDownload`, `WKURLSchemeHandler`, `AVAudioSession` and `MPRemoteCommandCenter`; deployment target is iOS 16.0).
- An iPhone or an iOS Simulator. For a physical device, select your Apple development team in the target’s **Signing & Capabilities** and change the bundle identifier if yours conflicts with `com.pocketremix.studio`.
- Python/FFmpeg/Demucs are **not** required for the iOS shell. If you use the optional neural server, run it on your PC as before and enter its URL in **Music → Local server**; the app needs local-network permission for LAN addresses.

## Build and run

1. Open `ios/PocketRemixStudio.xcodeproj` in Xcode.
2. Choose the **PocketRemixStudio** scheme and your iPhone (or a simulator).
3. For a device, set your Team under **Signing & Capabilities**.
4. Press **Run**. Tap **Launch Studio** once to unlock Web Audio, as in the PWA.

Headless compile check (also run in `.github/workflows/ci.yml` on `macos-latest`):

```bash
xcodebuild \
  -project ios/PocketRemixStudio.xcodeproj \
  -scheme PocketRemixStudio \
  -configuration Debug \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build-ios \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  ONLY_ACTIVE_ARCH=NO \
  build
```

## What to verify on a real device (not yet tested here)

This shell was written and compile-checked in CI; **it has not been run on a Mac, simulator or physical iPhone in the development environment used for this repository**, and no physical Nektar Impact LX25+ was available. Check on hardware:

1. Load the demo, press Play, lock the iPhone: audio should continue in the background and the Lock Screen should show the track/time.
2. On the Lock Screen/Control Centre, Play, Pause, Toggle, Stop and scrub should control the engine; the Now Playing time should stay in step (it follows the app's tempo rate).
3. Record a short take or export WAV/Project/MIDI config; confirm the exported files appear in **Files → On My iPhone → Pocket Remix → Exports** with the expected name and open/play. Then in Sessions confirm the Latest take button reads **Share audio file** and the Project file button reads **Share Project**; tap each and confirm the system Share sheet opens with the right file name/content (try Save to Files or AirDrop) for a live take, a WAV bounce and a `.prs.json` project. Cancel once and share again; confirm the browser PWA still downloads with **Download audio file** / **Export Project** instead of showing a Share sheet.
4. Plug in the LX25+ (USB camera adapter) and open the MIDI tab: with Core MIDI fallback active, pads/knobs/fader/keys should route through the existing profiles and Learn, and MIDI Out feedback/clock should reach the LX25+ when selected as output.
5. Make a phone call or trigger Siri while playing: playback should pause on interruption and resume when iOS allows; check that the engine transport and Now Playing state agree.
6. Connect to the optional local Demucs server and confirm local-network permission and HTTP/HTTPS access. For remote HTTPS servers no local-network prompt is needed.

## Honest limits

- **No macOS/Xcode run was available while writing this.** CI compiles the Swift target for the iOS Simulator, and the web-side bridge has Node tests and Chromium E2E coverage using a mocked native host. Behaviour on a real WKWebView, AVAudioSession background transitions, Lock Screen controls, Files saving, the Share sheet (`UIActivityViewController` presentation, temp-file write, large-file chunk messages and iPad popover) and Core MIDI hardware still needs the manual checks above.
- **Background audio still depends on WebKit.** The shell sets the `.playback` category, keeps the audio session active while playing and declares the `audio` background mode. WebKit may still throttle JavaScript timers in the background, which can affect JS-scheduled loops or MIDI clock output; the Web Audio graph, stems and already-scheduled loops are designed to keep playing.
- **Core MIDI is a fallback, not a second MIDI stack.** If Web MIDI works and lists ports, it is used first; Core MIDI takes over when Web MIDI is unavailable, fails, or reports no ports while Core MIDI sees devices. Both feed the same `MidiController` routing/profiles/Learn/MIDI Out.
- **AudioWorklet and secure-context APIs** (key-lock pitch shifter, `crypto.subtle`, Web MIDI) depend on how WebKit treats the local `prs://` scheme. The PWA already falls back when AudioWorklet or Web Crypto is unavailable; Core MIDI covers MIDI if Web MIDI is absent. The service worker is not registered under `prs://` because the assets are already local.
- **No IPA, TestFlight or App Store packaging is included.** This is an Xcode source target; code signing, provisioning profiles, App Store metadata and a 1024 px marketing icon (no AppIcon image set is bundled yet; the build uses the system placeholder) remain for distribution.
- **Spotify Web Playback SDK and DRM limits are unchanged.** Spotify playback in WKWebView depends on Spotify's browser support and Premium; Spotify audio is still not remixable.
- The optional local neural server still runs on your PC; it cannot run inside the iOS app.

## Files

| File | Purpose |
| --- | --- |
| `PocketRemixStudioApp.swift` | SwiftUI app entry and full-screen `WKWebView` wrapper. |
| `WebAppHost.swift` | Builds the web view, handles navigation/downloads, Files export destination, native Share sheet presentation (`UIActivityViewController`) and JavaScript alert/confirm/prompt panels. |
| `WebSchemeHandler.swift` | Serves `prs://app/…` from the bundled web assets. |
| `NativeBridge.swift` | Injects the bridge script, receives Now Playing/download/share messages, reassembles share chunks into a temp file, forwards remote commands. |
| `AudioSessionController.swift` | `.playback` audio session activation, interruption handling and media-services reset. |
| `NowPlayingController.swift` | Now Playing metadata and remote command centre targets. |
| `CoreMidiBridge.swift` | Core MIDI client/ports, endpoint listing, incoming forwarding and outgoing MIDI send. |
| `Resources/PRSNativeBridge.js` | Low-level `window.prsNative` / `window.prsNativeMidi` injected at document start, including chunked `shareFile` messages. |
| `Info.plist` | Background audio mode, Files sharing keys, orientations, local-network description and ATS web-content exceptions. |
| `Assets.xcassets` | Accent/launch colours (no AppIcon image set yet). |

Web-side files added for the shell: `js/ios-bridge.js` (optional bridge, Share sheet capability/payload shim, Core MIDI shim and MIDI packet parsing), `js/ui-utils.js` (filename hints before downloads), `js/midi-engine.js` (Core MIDI fallback), `js/app.js` (Now Playing sync, remote transport commands, interruption handling, Sessions Share labels/actions), `tests/node/ios-bridge.test.mjs` and the native-shell step in `tests/e2e/run-e2e.mjs`.
