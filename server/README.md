# Optional local Demucs server

This FastAPI service turns your Windows or Linux PC into a private stem-separation server for Pocket Remix Studio. It uses Meta's open-source **Demucs** (`htdemucs` by default) and keeps audio on your machine/network. The iPhone app sends the file (or a server-library path); the PC returns four WAV stems and caches them by content hash.

## Requirements

- Windows 10/11 or a modern Linux distribution, 64-bit.
- Python **3.10–3.12** (64-bit on Windows).
- NVIDIA RTX 3060 Ti or RTX 2070 with 8 GB VRAM (CPU-only also works, slower).
- Current NVIDIA driver. PyTorch's CUDA wheels bundle the CUDA runtime; you do not need the full CUDA toolkit.
- **FFmpeg** strongly recommended for MP3/AAC/M4A/FLAC reliability:
  - Windows: `winget install Gyan.FFmpeg` then open a new terminal.
  - Debian/Ubuntu: `sudo apt install ffmpeg`.
- First separation downloads the model weights (internet needed once). After that the server can run offline on your LAN.

## Windows setup

1. Install Python 3.11 64-bit from <https://www.python.org/downloads/> and enable **Add python.exe to PATH**.
2. Open PowerShell in the `server` folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install_windows.ps1
   ```

   It creates `server\.venv`, installs PyTorch CUDA 12.1 wheels, then FastAPI and Demucs.
3. Install FFmpeg if you have not: `winget install Gyan.FFmpeg` (open a new terminal afterwards).
4. Put music files in `server\Music` (or set `PRS_MUSIC_DIR` to another folder).
5. Start the server:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\run_windows.ps1
   ```

If the CUDA 12.1 wheel index is unavailable in your region, change `cu121` to `cu124` or `cu126` in `install_windows.ps1`. RTX 3060 Ti and RTX 2070 are both supported by those wheels. The server prints whether CUDA and the GPU were detected. If PowerShell says scripts are disabled, the `-ExecutionPolicy Bypass` argument above handles it for that run.

## Linux setup

```bash
cd server
chmod +x install_linux.sh run_linux.sh
./install_linux.sh
sudo apt install ffmpeg   # Debian/Ubuntu
export PRS_MUSIC_DIR="$HOME/Music"
./run_linux.sh
```

The scripts use `.venv/bin/python`; do not run with the system Python directly.

## Desktop app (one-click install/start, no terminal)

In the Pocket Remix Studio desktop app (Windows/Linux), open **MIDI → Desktop & audio**:

- **Install Server Prerequisites** copies this `server/` folder into the app's user-data directory and runs `install_windows.ps1 -NoPause` (PowerShell) or `install_linux.sh` (bash) with live output in the app log. Python 3.10–3.12 and FFmpeg remain separate system prerequisites; PyTorch CUDA wheels, FastAPI and Demucs are downloaded by the installer.
- **Start Local Server** launches `.venv` Python `main.py` on `http://127.0.0.1:8000` (inside the app's copy of the server, with its own `Music/` and `data/`), waits for `/api/health`, and fills the server URL automatically.
- **Stop Server**, **Open Server Folder** and the **Local server log** are in the same panel. The desktop app sets `PRS_HOST=127.0.0.1`, so phone access over Tailscale/Cloudflare needs the manual scripts below (which still bind `0.0.0.0`) or setting `PRS_HOST=0.0.0.0`.
- The desktop workspace is under Electron user data, not the installed program folder. Removing the app's user-data folder deletes the local `.venv` and cached stems.

## Connect from the iPhone

Because the PWA is served over HTTPS, Safari refuses to fetch a plain `http://192.168.x.x:8000` server (mixed content). Choose one of these:

### Option A — Tailscale Serve (recommended, private)

Install Tailscale on the PC and iPhone, sign in to the same tailnet, then on the PC:

```bash
tailscale serve --bg 8000
```

Tailscale prints an `https://<machine>.<tailnet>.ts.net` URL. Enter that URL in **Music → Local server URL** and tap **Save & Test**. The server binds `0.0.0.0` by default, but Tailscale Serve proxies to it over the tailnet; no router port forwarding is needed.

### Option B — Cloudflare Tunnel

```bash
cloudflared tunnel --url http://localhost:8000
```

Use the printed `https://….trycloudflare.com` URL. Audio is processed on your PC; the tunnel is only transport. Quick tunnels are temporary and may change URL when restarted.

### Option C — Serve the app from a trusted local HTTPS endpoint

If you serve this project's files and API from the same PC over trusted HTTPS (for example via Caddy with a local CA installed and trusted on the iPhone), open the PWA from that address and use its origin (or leave the URL blank? set the same origin) as the server URL. A self-signed certificate that Safari does not trust will not enable service workers properly.

### Option D — the preview page plus Tailscale Funnel

If you need a public URL, `tailscale funnel 8000` exposes the local server over HTTPS; consider access controls because it is reachable from the internet.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PRS_MUSIC_DIR` | `server/Music` | Folder browsed in the Server Music Library. |
| `PRS_DATA_DIR` | `server/data` | Uploads, cache and metadata. |
| `PRS_MODEL` | `htdemucs` | `htdemucs`, `htdemucs_ft` (4× slower), `mdx_q`, etc. |
| `PRS_DEVICE` | `auto` | `auto`, `cuda`, or `cpu`. |
| `PRS_SEGMENT` | `7` | Segment seconds; htdemucs supports up to 7.8. Lower for less VRAM. |
| `PRS_OVERLAP` | `0.25` | Overlap between segments. |
| `PRS_SHIFTS` | `1` | Shift trick passes; each doubles time. |
| `PRS_MAX_UPLOAD_MB` | `250` | Upload limit. |
| `PRS_ALLOW_ORIGINS` | `*` | Comma-separated CORS allow-list; `*` is fine for a private LAN. |
| `PRS_SERVE_PWA` | `1` | Serve the PWA files beside `server/` at `/`. |
| `PRS_HOST` / `PRS_PORT` | `0.0.0.0` / `8000` | Bind address and port. |

## API

- `GET /api/health` — status, model, device, CUDA/GPU, Torch/Demucs versions, FFmpeg, queue depth.
- `POST /api/separate` — multipart `file` (and optional `name`). Returns a job (`202` queued/processing, `200` cached done).
- `POST /api/separate-library` — JSON `{ "path": "relative/path/in/library" }`; separates a server-library file without uploading it.
- `GET /api/jobs/{id}` — status, progress, error, stem URLs, plus `hash`, `hash_prefix` and `library_path` cache-reference hints.
- `GET /api/jobs/{id}/stems/{stem}.wav` — `vocals`, `drums`, `bass`, or `other` WAV.
- `GET /api/cache` — list completed stem caches: `cache_dir`, `count`, `total_bytes` and `items` with `id`, `name`, `hash`, `hash_prefix`, `cache_bytes`, per-stem `stem_bytes` and `library_path`.
- `DELETE /api/cache/{id}` — delete one cached job folder and its in-memory entry; returns `{ "ok": true, "id": "...", "freed_bytes": N }`. `400` for an invalid id, `404` when missing, `409` while that song is still queued/processing. Failed jobs can be deleted too; uploads are not touched.
- `DELETE /api/cache` — delete every cached job folder and entry that is not queued/processing; returns `{ "ok": true, "removed": N, "freed_bytes": N }`. Active job folders are skipped, and uploaded originals in `data/uploads` are kept.
- `GET /api/library` — list audio files in `PRS_MUSIC_DIR`.
- `GET /api/library/track?path=...` — stream a library file (supports range requests through FileResponse).
- `/` — the PWA itself when `PRS_SERVE_PWA=1`.

## Caching and the preprocessing queue

- Job id = first 20 hex chars of the file's SHA-256 + model name.
- Cache: `server/data/cache/<job-id>/{vocals,drums,bass,other}.wav` + `meta.json`.
- Starting the server loads completed cache entries, so they remain instant cache hits after a reboot.
- Job and cache responses carry the full content `hash` plus a 20-character `hash_prefix` (the first 20 hex chars of the SHA-256; legacy cache entries without a stored hash use the job-id prefix). The app shows one **Music → Stem cache** row per song by matching offline audio and server caches on that content hash, with offline/server sizes, reference warnings for saved sessions/projects/loaded track, per-row **Delete** and **Clear all cached stems**. Project and session `stemCache` links are never rewritten by deletion; re-import or re-preprocess the same file to reconnect them.
- In the app, when Neural mode is selected and you import several files, the first is uploaded and awaited; the rest are uploaded and queued in the background. The **Preprocessing Queue** panel lists each job's state.
- In the Server Music Library, **Preprocess** sends the file path directly to the server and caches the stems. Later **Load** of that file hits the cache.
- Queued jobs are in memory only; if the server restarts mid-queue, re-import those files (their cache, if finished, remains).

## Troubleshooting

- **Health says “Demucs unavailable”** — the server is running but `demucs`/`torch` failed to import. Run `run_windows.ps1`/`run_linux.sh` from a terminal and read the printed error. Re-run the install script; make sure the venv is Python 64-bit.
- **First job is slow** — the model weights are downloading. Watch the server console. Later jobs reuse the cache.
- **CUDA out of memory** — the server automatically retries with a smaller segment and then CPU. For a permanent fix set `PRS_SEGMENT=5` and restart. Close games/other VRAM users.
- **MP3/AAC/FLAC load errors** — install FFmpeg and restart. Without FFmpeg, Demucs falls back to TorchAudio, whose compressed-format support is more limited.
- **“Mixed content” or “Could not reach the local server”** — the PWA is HTTPS and the URL is HTTP, or the phone is not on the same Tailscale/Cloudflare route. Use the HTTPS URL printed by Tailscale/Cloudflare. Confirm `/api/health` opens in the iPhone's browser at that exact URL.
- **App loads but server is off** — that is fine. Instant split, the demo, offline library, FX and WAV export still work.
- **Port already in use** — set `PRS_PORT=8080` (or another port) before running, and use that port in Tailscale/Cloudflare.

## Privacy

- Uploaded audio is stored in `server/data/uploads`; stems in `server/data/cache`.
- The server has no accounts, telemetry, external storage or paid API. CORS is open by default for convenience on a private network; set `PRS_ALLOW_ORIGINS` to your PWA's exact origin if you want to restrict it.
- Model weights are fetched from Meta/PyTorch's official URLs once and cached locally.
