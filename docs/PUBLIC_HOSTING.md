# Public hosting — standalone PWA on GitHub Pages

Pocket Remix Studio is hosted for free, with no build step and no server, on **GitHub Pages**:

- **Permanent HTTPS link:** <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>
- **Public repository:** <https://github.com/jkillagen42-cell/pocket-remix-studio-app> (public)
- **Private development repository:** <https://github.com/jkillagen42-cell/Pocket-Remix-Studio> (stays private; full history, docs, tests, server, desktop and iOS sources stay here)

GitHub Pages for a private repository needs a paid GitHub plan, so the PWA is published from a separate public repository that contains **only the files needed to host it**. The FreeMilk project holds both repositories side by side in one project folder: the private repository is `Pocket Remix Studio/` and the public repository is `pocket-remix-studio-app/`, so a chat in this project can commit and push either one with the connected GitHub account.

## What is published

`index.html`, `manifest.webmanifest`, `sw.js`, `css/app.css`, the 19 browser modules in `js/` (everything except `js/package.json`), `icons/icon-192.png`, `icons/icon-512.png`, `icons/apple-touch-icon.png`, `README.md` (copied from `deploy/public-pwa/README.md`), `.nojekyll` and `.github/workflows/pages.yml` — 29 files.

## What stays private

`docs/`, `tests/`, `server/`, `desktop/`, `ios/`, `package.json`, `js/package.json`, `scripts/`, this repository's other `.github/workflows/` files, `.gitignore` and the whole private git history. The local staging folder `public-pwa/` is ignored by `.gitignore`.

## How it works

1. `.github/workflows/pages.yml` in the **public** repository deploys the static files to GitHub Pages with `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3` (`path: .`, which skips `.git` and `.github`) and `actions/deploy-pages@v4` on every push to `main` and on manual dispatch.
2. GitHub Pages needed one repository setting: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The GitHub Actions `GITHUB_TOKEN` cannot create a Pages site (`Resource not accessible by integration`: creating one needs repository-admin rights), so this was set once in the public repository's settings.
3. The public repository was created and the first PWA publish was pushed through the connected GitHub integration, with no extra token or manual repository setup.
4. For future releases, `.github/workflows/publish-public-pwa.yml` in the private repository optionally automates publishing when the `PUBLIC_PAGES_TOKEN` repository secret is present: it runs `node scripts/sync-public-pwa.mjs public-stage` (copying the allow-listed files plus `deploy/public-pwa/pages.yml` and checking every local `index.html` and `sw.js` reference), ensures the public repository exists, commits the staged files as a single fresh commit and force-pushes it to `main` of the public repository. Without the secret it skips publishing with a notice instead of failing.
5. Without that secret, ask a FreeMilk chat in this project to republish the PWA: it copies the same allow-listed files into `pocket-remix-studio-app/` and pushes them with the connected GitHub account. The public Pages workflow then deploys.

The force-push means the public repository always holds exactly one commit with the latest published snapshot: no private history, docs, tests, server code, desktop/iOS sources, credentials or personal information are sent. The public repository is public, so treat every allow-listed file as public.

## Optional automatic publishing token

Only needed if private-repository pushes should republish the public PWA without asking a chat. The public site already works without it.

1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - **Resource owner:** `jkillagen42-cell`
   - **Repository access:** **Only select repositories → `pocket-remix-studio-app`**
   - **Repository permissions:** **Contents: Read and write**, **Pages: Read and write**, **Administration: Read and write**
   - Generate and copy the token.
2. Open the private repository `Pocket-Remix-Studio` → **Settings → Secrets and variables → Actions → New repository secret**:
   - **Name:** `PUBLIC_PAGES_TOKEN`
   - **Secret:** the token
3. Any later push to `main` that changes PWA files, `deploy/public-pwa/**`, the sync script or the publish workflow republishes the public repository automatically. You can also run **Actions → Publish standalone PWA to GitHub Pages → Run workflow** any time.

The token is stored only as a GitHub Actions secret and is never written into either repository or served on the site. Revoke it and replace the secret to rotate.

## Manual fallback without Actions

From the private repository run `node scripts/sync-public-pwa.mjs public-pwa`, copy the contents of `public-pwa/` (without its `.git`) into a checkout of the public repository, then commit and push to `main`.

## Verified live site (2026-12-18)

- The public deploy workflow passed (`deploy`, 11 s) and the site is live over HTTPS with no sign-in and no FreeMilk host: `window.isSecureContext` is true and no request goes to any other host.
- The page loads with title **Pocket Remix Studio**. **Launch Studio** loads the built-in Neon Nights demo and the studio UI (Stem Mixer, FX Rack, Loops, tabs) without authentication.
- `manifest.webmanifest` loads (`application/manifest+json`) with `name` **Pocket Remix Studio**, `display: standalone`, relative `start_url: ./index.html` / `scope: ./` and the 192/512/180 icons.
- `icons/icon-192.png`, `icons/icon-512.png` and `icons/apple-touch-icon.png` return HTTP 200 `image/png` at exactly 192×192, 512×512 and 180×180 pixels.
- `sw.js` loads (200, `application/javascript`) with cache `pocket-remix-v11`; every one of its 25 `APP_SHELL` entries returns HTTP 200 (index.html, css/app.css, manifest, all 19 JS modules and the three icons). The registration code resolves to `/pocket-remix-studio-app/sw.js`.
- **Not verified:** the browser used for the inspection exposes no Service Worker API (`navigator.serviceWorker` is undefined), so service-worker registration, activation and the populated cache could not be observed there. A real Safari session on the iPhone 11 is the remaining device check — the app's Settings diagnostics will read "Service worker: supported" once it has loaded the site. The app is also fully usable online without the service worker.

See [INSTALL_IPHONE.md](INSTALL_IPHONE.md) for the iPhone install steps and [README.md](../README.md) for the app overview.
