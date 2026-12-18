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

## Verified automated run

The browser test page was run in the iPhone WebKit preview: **all 5 tests passed**.

- Helpers: `clamp`, `fmtTime`, `fmtBytes` passed.
- BPM detector: 100 BPM clicks → **100.2 BPM** at offset **0.200 s**; 128 BPM clicks → **127.8 BPM** at offset **0.190 s**.
- Demo synth: four 19.2 s stereo stems generated; every stem non-silent; peaks ≤ 1.
- Instant DSP split: four stems sum back to the mix with maximum error **2.26e-8**.
- FX rack: all ten effects built; 50% Low-pass mapped to **2,191 Hz**; 50% Bass Boost mapped to **+9.0 dB**; bitcrusher fallback curve present.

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

1. Run `install_windows.ps1` (PowerShell) or `install_linux.sh`, then start with the matching run script.
2. Open `http://127.0.0.1:8000/api/health` on the PC. Confirm `status: ok`, `demucs_available: true`, `cuda: true`, GPU name and model.
3. POST a small WAV to `/api/separate`. Poll `/api/jobs/{id}` until done. Download all four stems and confirm WAV headers/audio.
4. Repeat the same file. Confirm the job ID is unchanged and status is done immediately (cache hit).
5. Put a WAV in `PRS_MUSIC_DIR`, confirm `/api/library`, stream `/api/library/track?path=...`, and POST `/api/separate-library`.
6. Force an OOM (very large segment) and confirm the server retries with a smaller segment and then CPU.
7. Stop and restart the server; confirm completed cache entries load and serve immediately.
8. From the iPhone preview, use the HTTPS Tailscale/Cloudflare URL and confirm no mixed-content error.

## Test data safety

- `.gitignore` excludes `server/.venv`, `server/data`, `server/Music`, caches and `__pycache__`.
- No test audio, tokens, API keys or credentials are committed.
