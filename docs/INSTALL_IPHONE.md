# Install Pocket Remix Studio free on iPhone 11

Pocket Remix Studio is a zero-build static PWA. Its everyday use needs **no Apple Developer account, Mac, paid subscription, cloud processing or paid API**: demo playback, Instant stem split, FX, loops, recording, Offline Library and WAV export run in Safari on the iPhone.

## Direct link

- **Permanent HTTPS link (GitHub Pages):** <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>
  - Hosted for free by GitHub Pages from the separate public repository [jkillagen42-cell/pocket-remix-studio-app](https://github.com/jkillagen42-cell/pocket-remix-studio-app). The development repository stays private; only the static PWA files are copied to the public repository. No sign-in and no FreeMilk hosting are involved. Hosting details and the optional automatic publish token are described in [PUBLIC_HOSTING.md](PUBLIC_HOSTING.md).
  - The link serves the app, `manifest.webmanifest` (standalone, relative scope, 192/512/180 icons) and the `pocket-remix-v11` service worker that precaches the full app shell.
  - **Verified live (2026-12-18):** the HTTPS page loads without sign-in with title **Pocket Remix Studio**, Launch Studio runs the Neon Nights demo, the manifest and all three real PNG icons return 200 at their declared sizes, and every service-worker app-shell entry returns 200. Real Safari Home Screen install and service-worker activation on the iPhone still need the on-device check; see [PUBLIC_HOSTING.md](PUBLIC_HOSTING.md) for the full verification record.

## Install on the iPhone 11 (free)

1. Open the HTTPS link above in **Safari** on the iPhone 11 (not in an in-app browser).
2. Tap **Share → Add to Home Screen → Add**.
3. Launch **Pocket Remix** from the Home Screen icon. It runs in standalone mode with no FreeMilk app or account.
4. Tap **Launch Studio** once. iOS requires this first gesture to unlock Web Audio.
5. The synthesized demo loads. Use **Music → Choose Audio Files** for your own songs, or **Record live remix** and **Export WAV** in Sessions.
6. After the first load, the service worker caches the whole app. In Airplane Mode the Home Screen app still opens, loads the demo, splits imported tracks with Instant DSP, applies FX, loops, records and exports WAV, and reloads the Offline Library and saved sessions.
7. For updating: open the app once while online; the network-first service worker picks up a new publish and stores the fresh app shell.

No payment is required for any of this. The optional Demucs server (neural stems) is free open-source software that runs on your own Windows/Linux PC, not in the cloud; Python/PyTorch/FFmpeg are separate prerequisites. The optional Spotify player uses your own free Client ID and, for playback, Spotify Premium; the studio is fully usable without it.

## Hosting and updates (independent of FreeMilk)

- The PWA is a plain static site with no build step and no server. The public repository contains only the 28 allow-listed files (the PWA files plus `README.md`, `.nojekyll` and `.github/workflows/pages.yml`); it was created and seeded through the connected GitHub integration, with no extra token.
- In the public repository, `.github/workflows/pages.yml` deploys those files with GitHub Actions on every push to `main`. GitHub Pages' source was set once to **GitHub Actions** in the public repository settings, because the Actions `GITHUB_TOKEN` cannot create a Pages site itself (`Resource not accessible by integration`).
- `scripts/sync-public-pwa.mjs` copies only the allow-listed files, checks every `index.html`/`sw.js` reference, and is used by the optional private `.github/workflows/publish-public-pwa.yml`: with the `PUBLIC_PAGES_TOKEN` repository secret it republishes the public repository automatically on PWA-changing pushes to `main`; without the secret it skips with a notice. Without the secret, ask a FreeMilk chat in this project to republish the PWA — it copies the same files into `pocket-remix-studio-app/` and pushes them with the connected GitHub account.
- Any other HTTPS static host (for example Cloudflare Pages or Netlify) can also serve the same files; the app uses relative paths, a relative manifest scope and a relative service-worker scope, so it works in a subpath such as `/pocket-remix-studio-app/` as well as at a domain root.
- Full step-by-step hosting setup, token permissions, manual fallbacks and verification checks: [PUBLIC_HOSTING.md](PUBLIC_HOSTING.md).

## What was verified automatically

- **`tests/node/pwa.test.mjs`:** checks the manifest (`Pocket Remix Studio` / `Pocket Remix`, standalone display, relative start URL and scope, theme/background colours), verifies the 180×180 Apple touch icon and 192×512 icons are real PNGs of the declared sizes, verifies every `APP_SHELL` entry exists, and walks the ES-module import graph from `js/app.js` to confirm every imported module is cached. It also checks the service worker's install, cache-addAll, skipWaiting, cache cleanup, clients.claim, fetch and navigation-fallback handlers.
- **Chromium E2E step 7/7:** registers the real service worker on a local `127.0.0.1` origin, confirms the active worker controls the page and that its cache contains the page, manifest, CSS, JS modules, worklets and icons. It then sets the browser offline, reloads from the service-worker cache, confirms the offline page boots and **launches the 19.2 s / 100 BPM demo with no network**.
- **Public GitHub Pages check (2026-12-18):** the live HTTPS page loads with no sign-in and no other host, Launch Studio runs the Neon Nights demo, the manifest and real 192/512/180 PNG icons return 200, and every service-worker app-shell entry returns 200. The inspecting browser exposes no Service Worker API, so registration/activation and the populated cache could not be observed there. **Not verified here:** installing from Safari's Share menu, a Home Screen launch, actual service-worker activation and iOS filesystem/IndexedDB persistence on a physical iPhone 11 still need the on-device check above. The Chromium E2E uses a local static server on `127.0.0.1`.

## Optional native iOS shell (Xcode / FreeMilk iOS Builds) — costs and signing limits

Researched from FreeMilk's own site and documentation (December 2026). This native shell is **optional** and is not needed for the free PWA route above:

- FreeMilk is a **free, ad-supported** iPhone coding agent with a daily model allowance and no subscription or per-token bill. It compiles Swift/SwiftUI projects on remote Macs and streams a live simulator to your iPhone. Remote builds and the streamed simulator need an internet connection.
- **Building/previewing a native app is free**, but FreeMilk's docs distinguish a streamed simulator preview from an installed app: a preview is not installed on the iPhone. Installing a native build on your own iPhone needs a **device build with code signing and device setup**.
- **Apple signing cost:** FreeMilk's Terms say publishing to **TestFlight or the App Store requires your own Apple Developer Program membership**. The program costs **$99/year** for individuals/organizations; eligible nonprofits, accredited educational institutions and government entities can apply for a fee waiver. Free apps pay Apple no commission; paid apps/in-app purchases/subscriptions pay Apple's 15% Small Business or 30% standard commission.
- Apple restricts over-the-air ad-hoc/TestFlight distribution to paid developer accounts. Free Personal Team signing in Xcode on a Mac costs $0, but needs a Mac and a plugged-in iPhone, and those apps expire after **7 days** and must be re-signed. FreeMilk documents that you can export the complete Xcode project to continue on a Mac. FreeMilk's build workflow does not replace Apple's distribution requirements.
- **Bottom line for a $0 everyday install:** the installable PWA is the only route that needs no Apple Developer Program, no Mac, no subscription and no cloud processing. The native iOS shell (in `ios/`) is an optional extra and still needs an Apple signing path for a device install; it also has not been run on a physical iPhone in this environment.

Sources:

- [FreeMilk home](https://www.freemilk.ai/) — free, ad-supported; iOS Builds description.
- [How to Build an iPhone App Without a Mac in 2026](https://www.freemilk.ai/blog/build-an-iphone-app-without-a-mac) — free build/test; $99/year to publish or use TestFlight.
- [How to Vibe Code an iOS App Without Xcode](https://www.freemilk.ai/blog/vibe-code-ios-app-without-xcode) — preview vs installed device build; signing and device setup.
- [How Much Does It Cost to Make an iPhone App in 2026?](https://www.freemilk.ai/blog/how-much-does-it-cost-to-make-an-iphone-app) — $0 with FreeMilk; Apple membership, commission and fee waivers.
- [Publish an AI-Built App to the App Store](https://www.freemilk.ai/blog/publish-an-ai-built-app-to-the-app-store) — membership, TestFlight and App Review requirements.
- [FreeMilk Terms of Service](https://www.freemilk.ai/terms) — Apple Developer Program requirement for TestFlight/App Store.
- [FreeMilk on the App Store](https://apps.apple.com/us/app/milq-ai-mobile-app-builder/id6767423666).
