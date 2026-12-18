# Public hosting — standalone PWA on GitHub Pages

Pocket Remix Studio is hosted for free, with no build step and no server, on **GitHub Pages**:

- **Permanent HTTPS link:** <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>
- **Public repository:** <https://github.com/jkillagen42-cell/pocket-remix-studio-app> (public)
- **Private development repository:** <https://github.com/jkillagen42-cell/Pocket-Remix-Studio> (stays private; full history, docs, tests, server, desktop and iOS sources stay here)

GitHub Pages for a private repository needs a paid GitHub plan, so the PWA is published from a separate public repository that contains **only the files needed to host it**.

## How it works

1. `.github/workflows/publish-public-pwa.yml` runs in the private repository on every push to `main` that changes the PWA, its icons/manifest/service worker or the public packaging files, and on manual dispatch.
2. It runs `node scripts/sync-public-pwa.mjs public-stage`, which copies the allow-listed files into a fresh staging folder and checks every local `href`/`src` in `index.html` and every `./…` app-shell path in `sw.js`.
3. With the `PUBLIC_PAGES_TOKEN` repository secret it ensures the public repository exists, commits the staged files as a single fresh commit and force-pushes that commit to `main` of `jkillagen42-cell/pocket-remix-studio-app`.
4. It makes sure GitHub Pages is enabled for the public repository (source: **Deploy from a branch**, branch `main`, folder `/`) and that HTTPS is enforced, then requests a Pages build. Every push to the public `main` also rebuilds the site automatically.
5. The public site is served statically (`.nojekyll` disables Jekyll) at <https://jkillagen42-cell.github.io/pocket-remix-studio-app/>. It needs no authentication, no FreeMilk hosting and no account.

The force-push means the public repository always holds exactly one commit with the latest published snapshot: no private commit history, docs, tests, server code, desktop/iOS sources, credentials or personal information are sent. The public repository is public, so treat every file in the allow-list as public.

### What is published

`index.html`, `manifest.webmanifest`, `sw.js`, `css/app.css`, the 18 browser modules in `js/` (everything except `js/package.json`), `icons/icon-192.png`, `icons/icon-512.png`, `icons/apple-touch-icon.png`, plus `README.md` (copied from `deploy/public-pwa/README.md`) and `.nojekyll` — 27 files in total.

### What stays private

`docs/`, `tests/`, `server/`, `desktop/`, `ios/`, `package.json`, `js/package.json`, `scripts/`, `.github/workflows/` of this repository, `.gitignore` and the whole private git history. The local staging folder `public-pwa/` is ignored by `.gitignore`.

## One-time setup (about 3 minutes, free)

1. **Create the public repository.** On GitHub (web or the GitHub app), create an empty repository named `pocket-remix-studio-app` under `jkillagen42-cell`, visibility **Public**. Do not add files if you can avoid it (a README is harmless; the publisher replaces the branch with a single commit).
2. **Create a fine-grained access token.** GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
   - **Token name:** `Pocket Remix Pages publisher`
   - **Resource owner:** `jkillagen42-cell`
   - **Expiration:** your choice (fine-grained tokens expire within 366 days)
   - **Repository access:** **Only select repositories** → `pocket-remix-studio-app`
   - **Repository permissions:**
     - **Contents:** Read and write (push the PWA files)
     - **Pages:** Read and write (enable Pages and request builds)
     - **Administration:** Read and write (enable Pages / enforce HTTPS)
   - Generate the token and copy it. (`Metadata: read` is added automatically.)
   - If you instead pick **All repositories**, the workflow can also create the public repository itself when it is missing; grant `Administration: read and write` (or the `Repository creation: read and write` permission) for that.
3. **Add the repository secret to the private repository.** GitHub → `Pocket-Remix-Studio` → **Settings → Secrets and variables → Actions → New repository secret**:
   - **Name:** `PUBLIC_PAGES_TOKEN`
   - **Secret:** the token from step 2
4. **Run the publish workflow.** GitHub → `Pocket-Remix-Studio` → **Actions → Publish standalone PWA to GitHub Pages → Run workflow** (branch `main`). Any later push to `main` that changes the PWA publishes automatically.

The token is only stored as a GitHub Actions secret and is never written into the repository or the public site. Rotate it by revoking the old token and replacing the `PUBLIC_PAGES_TOKEN` secret.

If a step cannot be done automatically the workflow prints a warning with the exact next step; the manual fallbacks are:

- **Pages not enabled automatically:** public repository → **Settings → Pages → Source: Deploy from a branch → branch `main`, folder `/ (root)` → Save**, then **Enforce HTTPS**.
- **Repository not created automatically:** create the empty public repository (step 1) and re-run the workflow.
- **Token not set:** the workflow still stages and validates the public files, then skips publishing with a notice. It does not fail.

## Future releases

- Normal flow: commit and push to `main` of the private repository. If any PWA file changed, the workflow republishes the public repository and Pages rebuilds (the public README and `.nojekyll` are refreshed too). The network-first service worker picks up the new app shell on the next online launch.
- Release tags: the desktop `Release` workflow already runs from the same `main` commits, so the PWA is published by the time a release is cut. If a release only changes docs or packaging, use **Run workflow** on the publish workflow when you want to force a refresh.
- Manual fallback without Actions: from the private repository run `node scripts/sync-public-pwa.mjs public-pwa`, copy the contents of `public-pwa/` into a checkout of the public repository (without its `.git`), then commit and push. Locally, `public-pwa/` is a disposable staging folder.

## Verifying the public site

Open <https://jkillagen42-cell.github.io/pocket-remix-studio-app/> without signing in and check:

- the page title is **Pocket Remix Studio** and the studio loads with no authentication;
- `manifest.webmanifest` returns a `standalone` manifest with `./` scope and 192/512/180 icons;
- `sw.js` returns the `pocket-remix-v11` service worker caching the full app shell;
- `icons/icon-192.png`, `icons/icon-512.png` and `icons/apple-touch-icon.png` return PNG images;
- opening the link in Safari on the iPhone 11 and using **Share → Add to Home Screen** gives the standalone **Pocket Remix** app, which still opens and plays the demo offline.

The private repository is untouched by publishing: it keeps its own `origin`, history, docs, tests and workflows.

See [INSTALL_IPHONE.md](INSTALL_IPHONE.md) for the user install steps and [README.md](../README.md) for the app overview.
