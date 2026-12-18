# Pocket Remix Studio — MIDI & Nektar Impact LX25+ Guide

Last reviewed for **v2.4.0**.

> **Hardware testing honesty:** the LX25+ mapping in this guide is built from Nektar's official *Impact LX25+ User Guide* (Pad Map 1 = notes 36–43; User Presets 1/4/5 controller numbers) plus the community Ardour LX transport map (CC 102–107 on channel 16) because the official manual makes the transport buttons programmable but does not print one universal set of transport CCs. **No physical Impact LX25+ was available while building v2.0.0 or the v2.4.0 native iOS shell.** Every mapping is editable with MIDI Learn, and a complete virtual LX25+ surface is built into the app so the entire MIDI path can be tested without hardware.

## Quick start

1. Install and launch the desktop app (Windows 11 x64 or Linux x64) or open the PWA.
2. Connect the Impact LX25+ with its USB cable. It is a USB-MIDI class device; Windows 11 and Linux normally need no vendor driver.
3. Open **MIDI** in the bottom bar and tap **Enable MIDI**. The desktop app grants MIDI permission automatically; in Chrome/Edge or a Web MIDI-capable Safari, allow MIDI when asked. The app also starts MIDI on **Launch Studio**.
4. Leave the LX25+ in its factory **Pad Map 1** (notes 36–43 — the default). The app auto-detects **Preset 1 (GM Instrument)**, **Preset 4 (Learn Friendly 1)** or **Preset 5 (Learn Friendly 2)** from the first knob/fader CC; if your unit is in another preset, select it in **LX25+ hardware preset** or use Learn.
5. Press pads or move knobs. The status pill turns **MIDI connected**, the input monitor lists messages, and the virtual surface highlights active keys.

If the LX25+ is not shown in **MIDI input**:

- Tap **Refresh** (re-scans ports).
- Confirm no other app has taken exclusive MIDI access.
- On Linux, check that `snd-seq` / ALSA MIDI seq is available (`aconnect -l` can list clients). The desktop app uses Chromium's Web MIDI, which talks to ALSA/PipeWire's MIDI sequencer.
- On Windows, check **Device Manager → Sound, video and game controllers** for the LX25+ and that it appears in MIDI settings.
- The **virtual surface** always works even when no hardware is present.

## Default mapping — `LX25+ Studio` profile

This is the profile loaded first. It uses the official Pad Map 1 note numbers and the LX25+ knob/fader CC numbers for the selected hardware preset.

| Control | Physical source | Action | Notes |
| --- | --- | --- | --- |
| Pad 1 | Note 36 | Toggle **Vocals** mute | Toggles the same mute as the mixer’s M button. |
| Pad 2 | Note 37 | Toggle **Drums** mute | |
| Pad 3 | Note 38 | Toggle **Bass** mute | |
| Pad 4 | Note 39 | Toggle **Other** mute | |
| Pad 5 | Note 40 | Trigger **Sample 1** | Uses the captured 1-beat sample pad 1; quantized to the current grid. |
| Pad 6 | Note 41 | Trigger **Sample 2** | |
| Pad 7 | Note 42 | Toggle **4-beat loop** | Tap again to clear. Uses the current beat grid. |
| Pad 8 | Note 43 | Toggle **8-beat loop** | |
| Knob 1 | Preset-dependent CC | **Vocals** volume | 0–127 mapped continuously to the stem fader. |
| Knob 2 | Preset-dependent CC | **Drums** volume | |
| Knob 3 | Preset-dependent CC | **Bass** volume | |
| Knob 4 | Preset-dependent CC | **Other** volume | |
| Knob 5 | Preset-dependent CC | **Low-pass** amount | Applies to the current FX Rack target (Mix by default). |
| Knob 6 | Preset-dependent CC | **High-pass** amount | Applies to the current FX Rack target. |
| Knob 7 | Preset-dependent CC | **Effects intensity** macro | Drives reverb/echo/delay/flanger/bitcrusher/distortion/vinyl proportionally on the current FX target. |
| Knob 8 | Preset-dependent CC | **Loop length** | Selects 1/4, 1/2, 1, 2, 4, 8 or 16 beats. If a loop is active, re-arms it at the new length; otherwise remembers the length for the next loop-pad press. |
| Fader | Preset-dependent CC | **Master volume** | |
| Keys | Notes 48–72 (C3–C5 by default) | **Chromatic sampler** | Plays the first captured sample relative to C4, or a built-in three-oscillator synth when no sample is captured. Velocity-sensitive; 12-voice limit with oldest-voice stealing. |
| Pitch bend | Pitch Bend message | **Pitch bend ±2 semitones** | Shifts all active sampler voices/samples. Spring-back is handled from incoming bend values. |
| Mod wheel | CC 1 | **FX modulation** (flanger + echo) | Assignable to any action with Learn. |
| Footswitch | CC 64 | **Play / Pause** | Assignable with Learn. Momentary pedal: the app reacts on press (value > 0). |
| Transport Loop | CC 102 (default guess) | Loop toggle | Defaults follow community Ardour map on any channel; **Learn this if your unit sends different CCs**. |
| Transport Rewind | CC 103 | Seek back 4 beats | |
| Transport Forward | CC 104 | Seek forward 4 beats | |
| Transport Stop | CC 105 | Stop and return to 0:00 | |
| Transport Play | CC 106 | Play / Pause | Aliases **transportPlay**; distinct from footswitch. |
| Transport Record | CC 107 | Start/stop live remix recording | |

Knob and fader CC numbers depend on the LX25+ hardware preset:

| LX25+ preset | Knob 1–8 CCs | Fader CC | How the app finds it |
| --- | --- | --- | --- |
| **Preset 1 · GM Instrument** | 74, 71, 5, 84, 78, 76, 77, 10 | 7 | CCs 74/71/5/78/76/77/10 | 
| **Preset 4 · Learn Friendly 1** | 89, 90, 96, 97, 116, 117, 118, 119 | 3 | CCs 89/90/96/97/116–119 (CC 3 = fader) |
| **Preset 5 · Learn Friendly 2** | 80, 81, 82, 83, 84, 85, 86, 87 | 3 | CCs 80–83/85–87 (CC 84 is ambiguous); CC 3 with Preset 5 context resolves to 5 |

**Ambiguities and caveats**

- CC 84 is Knob 4 on Preset 1 and Knob 5 on Preset 5. Auto-detect waits for another CC or for the preset to be known; if the very first knob you move is CC 84, tap a different knob once or choose the preset manually.
- CC 3 is the fader on Presets 4 and 5; auto-detect assumes Preset 4 unless Preset 5 was already detected. Use the preset selector or Learn if that is wrong.
- CC 7 is Fader on Preset 1 and can also appear in GM mixer presets. Presets 2/3 (GM Mixer 1–8 / 9–16) share CC 7 and cannot be auto-distinguished from channel data alone; choose a preset or Learn them.
- The official manual documents transport buttons as programmable/global but does not print factory transport CCs. The CC 102–107 defaults are a documented community convention. If your transport buttons send notes or other CCs, use Learn on the six Transport rows.
- MIDI channel is ignored by default (**Omni**). You can filter to one channel in **Listen to MIDI channel**; the filter applies to physical and virtual messages. Learning stores the exact channel of the learned message so the same CC on another channel does not collide.

## Built-in performance profiles

Switch profiles from **MIDI → Active profile**, or with **Program Change** (when enabled on the profile; 0 = first profile, 1 = second, and so on; the app switches only on Program Change messages and not on learned program overrides).

| Profile | Purpose | What changes from LX25+ Studio |
| --- | --- | --- |
| **LX25+ Studio** | Mixing and remixing | Default mapping above. |
| **LX25+ Live Remix** | Loop-first live set | Pads 1–4 → 1/4, 1/2, 1, 2-beat loops; Pads 5–8 → stem mutes; Knobs 1–4 → reverb, echo, delay, effects intensity; footswitch → reverse toggle. |
| **LX25+ Sampler** | Pad/sampler performance | Pads 1–8 → trigger Samples 1–8; Knobs 1–8 → low-pass, high-pass, reverb, echo, delay, distortion, flanger, vinyl; footswitch → arm sample capture. |
| **Universal MIDI** | Any USB MIDI controller | Pads (notes 36–43), keyboard (notes 48–72), pitch bend, mod wheel (CC 1), footswitch (CC 64) and transport CC 102–107 work; knobs/fader must be learned or assigned. |

**New Profile** copies the active profile. Custom profiles can be deleted; the four built-in profiles can be edited and reset but not deleted. Changes to actions, Learn overrides, keyboard zone, encoder mode, soft takeover and profile selection auto-save to `localStorage` immediately (`prs_midi_profiles_v1`, `prs_midi_settings_v1`) and restore on next launch. **Export MIDI Config** saves a JSON backup; the same configuration is also included in portable `.prs.json` project files.

## Project songs and scene chains (v2.3.0)

The mapping editor adds a **Project** action group for multi-song live projects and per-song scene chains. All 22 actions are available on every logical control through the action dropdown; the defaults are unchanged.

| Action | What it does |
| --- | --- |
| `project.nextSong` / `project.prevSong` | Load the next/previous song in the live project (wraps around). Needs at least two songs; the song’s audio loads from the demo, Offline Library or local server when it differs from the loaded track. |
| `project.song:0`–`project.song:7` | Load project song 1–8 directly (out-of-range indexes are ignored). |
| `scene.next` / `scene.prev` | Launch the next/previous scene in the active song’s chain. With no active scene, `scene.next` launches the first scene and `scene.prev` the last. |
| `scene.launch:0`–`scene.launch:7` | Launch scene 1–8 in the active song’s chain directly (out-of-range indexes are ignored). |

These are button-style actions: they fire on press, not on release, and they are not continuous. Map them to pads, the footswitch or transport buttons in **MIDI → Mapping editor**. Pad LEDs light a control mapped to `project.song:N` while that song is active, and to `scene.launch:N` while that scene is active. `scene.next`/`scene.prev` and the next/previous-song actions do not have their own LED state.

Scenes store the mixer/FX, quantize, loop, cues, pad banks and active bank/target — not audio or captured samples. Song and scene switches go through the same external-state reset as a project load, so relative encoders and soft takeover re-arm. Song audio is never embedded: manage songs and scenes in **Sessions → Project songs & scenes**; if a song’s track is missing, the switch reports an error and the song keeps its saved state until the audio is re-imported. No physical LX25+ was available to validate these new mappings or their LED feedback on hardware.

## Native Core MIDI fallback (iOS shell, v2.4.0)

The native iOS shell (`ios/`) wraps the same PWA in a SwiftUI/`WKWebView` app. Web MIDI is still tried first; **native Core MIDI is used automatically when Web MIDI is unavailable, rejected, or lists no inputs/outputs while Core MIDI sees devices**. The fallback appears in the MIDI tab as native Core MIDI, and is auto-enabled at launch inside the shell (the “Enable MIDI” button shows MIDI Enabled once connected).

- **Inputs and outputs** come from the system’s Core MIDI sources and destinations (USB/Lightning MIDI, network MIDI and other class-compliant devices the system exposes). The selected input uses the same auto-connect preference (LX25+ first, then the first connected input), channel filter, input monitor, profile detection, Learn overrides, stuck-note guard and panic paths as Web MIDI.
- **Hot-plug**: Core MIDI setup notifications refresh the port list and re-run input selection; unplugging the selected input releases notes and triggers panic, like the Web MIDI disconnect path.
- **MIDI Out**: the feedback/clock bytes use the same `MidiController` logic (pad LEDs 36–43, knob CC echo, transport CC 106, optional 24-PPQN clock, panic cleanup) and are sent to the selected Core MIDI destination.
- **Packet handling**: Core MIDI input packets are split into individual MIDI messages in `js/ios-bridge.js` with per-input buffering and running-status support; two-byte program-change/channel-pressure messages and real-time/SysEx bytes are passed through to the monitor.

The bridge is optional: in a browser/PWA, `js/ios-bridge.js` does nothing. **No physical LX25+ or other Core MIDI hardware was available for validation**, and the iOS shell has only been compile-checked and tested with a mocked native host in Chromium; real Core MIDI routing on an iPhone still needs the manual checklist in `ios/README.md`. Web MIDI availability inside `WKWebView` depends on WebKit and the local `prs://` scheme; Core MIDI is the fallback for that case.

## Relative encoders and soft takeover

Two per-profile settings in **MIDI → Profiles & preset** adapt knobs and faders whose physical positions do not match the current values:

- **Knob encoder mode** — applies to the eight knob controls (`knob1`–`knob8`) when they drive a continuous action (stem volumes, effects, master EQ, tempo, pitch, loop length, vibrato). The fader always remains absolute.
- **Soft takeover** — applies to absolute knobs and to the fader when they drive a continuous action.

Both settings are stored on the active profile, auto-save, survive reloads, are copied by **New Profile**, and travel in **Export MIDI Config** and `.prs.json` project files. **Reset Mappings** resets actions, Learn overrides, keyboard zone and the hardware preset, but deliberately keeps the profile’s encoder mode and soft takeover setting.

### Knob encoder modes

Use the convention that matches your controller’s endless-encoder mode. Each message is decoded into a signed step count:

| Mode | Positive steps | Negative steps | Zero / centre |
| --- | --- | --- | --- |
| **Absolute (0–127)** | CC value is the amount directly | — | — |
| **Relative · centre 64** | 65 → +1 … 127 → +63 | 63 → −1 … 0 → −64 | 64 → 0 |
| **Relative · two’s complement** | 1 → +1 … 63 → +63 | 65 → −63 … 127 → −1 | 64 or 0 → 0 |
| **Relative · sign bit** | 1 → +1 … 63 → +63 | 65 → −1 … 127 → −63 | 64 or 0 → 0 |

Behavior in a relative mode:

- Each knob keeps a running CC-scale accumulator (0–127) per profile. The first message seeds the accumulator from the current action value (for example the current stem fader or FX amount), so the first detent does not jump. If the current value is unknown, it starts at the centre value 64.
- Each decoded delta is added to the accumulator; the resulting `accumulator / 127` is sent to the action. A zero delta is ignored and does not redraw history.
- At 0 or 127 further movement in the same direction is clamped and produces no change until the encoder turns back. Full-scale travel is 127 detents for a 1:1 continuous action.
- Accumulators are independent per profile and logical control; changing the action, mapping, hardware preset, encoder mode, input or profile re-seeds them.
- Relative decoding applies only to physical knob CCs driving continuous actions (including CCs assigned with Learn or mapping overrides). Non-continuous actions on knobs keep their button-style press behavior, and the fader stays absolute. The **Input monitor** shows the decoded delta as `relative +1` / `relative −1` (and `at limit` when clamped).
- The on-screen **virtual knobs** always send absolute values through the simulated path and bypass relative decoding, so they stay usable while relative mode is on.

### Soft takeover

With **Soft takeover** enabled, absolute knobs and the fader must “pick up” the current action value before they change it:

1. The first incoming value is compared with the current value converted to a 0–127 target. If it is already exactly on target, the control engages immediately.
2. If not, values are suppressed until the physical control reaches or crosses the target value (moving either direction). The **Input monitor** shows `waiting to pick up` while suppressed.
3. On pickup the current action value is kept (no jump) and the control becomes active; subsequent CC values move the action normally. The monitor shows `picked up` for the crossing message.
4. Pickup state is cleared and re-armed whenever the app applies external mixer state or the mapping changes: profile switch, profile/mapping/preset edits, Learn/clear, device reconnect/change, controller preset change, encoder mode or soft takeover toggle, Undo/Redo, Reset, FX preset apply, manual mixer/FX/EQ/tempo/pitch slider changes, session/project load, FX target change and loading a new track. This prevents a stale gate after the parameter was changed elsewhere.
5. If the current action value cannot be determined, soft takeover does not block the control; the value is applied directly.

Soft takeover is skipped for non-continuous actions and for the virtual surface controls (which represent the current value directly). Relative modes and soft takeover are mutually exclusive on a knob: when the knob encoder mode is relative, the knob uses its accumulator; the fader still uses soft takeover when enabled.

### Quick troubleshooting

- If a knob jumps straight to a new value: enable **Soft takeover** for absolute knobs, or switch the knob to the relative mode that matches your controller.
- If a relative knob moves in the wrong direction or steps too far: try another relative convention. `Relative · two’s complement` and `Relative · sign bit` share the positive half (1–63) and differ on 65–127; `Relative · centre 64` treats 64 as zero and 127 as +63.
- If an absolute knob does nothing at first: it is waiting to pick up; move it until the Input monitor says **picked up** (cross the current value).
- If pickup engages at the wrong point after changing a sound or preset: switch profile or re-select the FX target/track to re-arm pickup; the app also re-arms automatically on external mixer changes listed above.

## MIDI Learn

1. Open **MIDI → Mapping editor**.
2. Find the logical control (any of the 8 pads, 8 knobs, fader, 6 transport buttons, pitch bend, mod wheel, footswitch, keyboard zone, previous/next profile).
3. Optionally pick a different action from its dropdown (every action is available on every control). For example: map **footswitch** to `transport.toggleRecord`, or **Pad 8** to `reverse.toggle`.
4. Tap **Learn** on the row; it says **Listening… move a control** for up to 12 seconds.
5. Move the physical control (or use the virtual surface). The app captures the next useful message, stores an exact-channel override, removes any conflicting override on another control, and saves the profile.
6. Tap **Clear** to drop the learned override and return to the profile’s default source. For the keyboard zone, Clear restores notes 48–72.

Notes:

- Learn accepts CC, note, pitch bend, channel pressure and program messages. For **Keyboard Zone**, press a single key; that note becomes the lowest key of the 25-note zone (base + 24).
- An override can map a source that is not a pad/knob CC, e.g. learning CC 20 to Knob 5. From then on CC 20 controls Knob 5 instead of the preset CC.
- Program Change can also be learned to a control; if a learned override exists for a Program Change, it wins over automatic profile switching.
- The keyboard zone applies to physical and virtual keyboard notes. Notes 36–43 are checked as pads first; to move the keyboard zone to overlap the pads, use pads first in mind or change the pad ranges via Learn.

## Stuck-note protection and panic

- Every note-on is tracked per channel/note. After **20 seconds** without a note-off it is automatically released. A maximum of **24 active notes** is kept; the oldest is released when exceeded.
- The app releases all tracked notes and momentary controls on window blur, page hide, page unload, visibility hidden, input disconnect, input change, profile switch, mapping reset, config import and **Panic**.
- The hardware/system **All Notes Off (CC 120)**, **All Sound Off (CC 123)** and **Reset All Controllers (CC 121)** messages trigger the same panic when received on the listened channel. (CC 121 only resets app-side state; it does not send MIDI back out.)
- **Panic** is in **MIDI → Controller** and assignable to any control (`transport.panic`). It releases all sampler/synth voices, zeroes pitch bend and releases momentary actions such as Vinyl Brake.
- When the LX25+ is disconnected, the app clears held notes immediately; reconnect with **Refresh** or by plugging it back in (auto-connect follows the LX25+ or first connected input).

## Chromatic sampler details

- The 25-note keyboard zone triggers `synth.play`. If at least one captured sample exists, the first captured sample is pitched relative to **C4 (MIDI 60)**. Otherwise the app builds a small triangle + sine sub + upper harmonic voice with a low-pass filter.
- Pitch bend is ±2 semitones and applies smoothly to active voices. Vibrato (default action on `synth.vibrato`, assignable) adds a 5.4 Hz detune vibrato.
- Up to 12 voices are kept; the oldest is stolen. `Panic` and profile/track changes release voices. Starting a new track session also releases sampler voices.
- The mod wheel’s default action (`fx.modulation`) is a rack modulation, not sampler vibrato; map `synth.vibrato` to the mod wheel with Learn if you want wheel vibrato.
- Captured sample pads are **not** stored in sessions or project files (audio is not embedded in `.prs.json`), so the sampler falls back to its synth after a reload until a sample is captured again.

## Input monitor and diagnostics

The monitor lists the last 60 messages (newest first): time, type, channel, CC/note/value, mapped logical control, action, preset used, and whether the message was filtered by channel, captured by Learn, matched by a learned override, or simulated from the virtual surface. **Clear** empties the display. Monitor recording can be turned off in Controller.

The app’s default page global `window.pocketRemixStudio` exposes `midi` (the controller), `midiSampler`, `midiSnapshot` and helpers for diagnostics in DevTools. It contains no secrets.

## MIDI Out feedback, LED control and clock sync

Open **MIDI → Controller** to route MIDI feedback to a controller or external gear:

- **MIDI output (feedback & clock)** — `Off` (default), `Simulated output (record only)`, or a detected hardware MIDI output (matching LX25+ outputs are labelled). **Refresh** rescans both inputs and outputs.
- **Feedback & panic channel** — channel 1–16 used for pad/knob/transport LED messages and panic channel messages (default 1).
- **LED feedback** — send pad/knob LED states and the transport playback indicator (default on, but only transmits when an output is selected).
- **MIDI clock + transport out** — optional continuous MIDI clock and transport messages while the transport is playing (default off).

These four settings auto-save in MIDI settings (`prs_midi_settings_v1`), are exported in **Export MIDI Config**, and are included in `.prs.json` projects. Output selection is independent of the input filter.

### LED feedback conventions

The app uses simple, documented MIDI messages; the LX25+ and other controllers do not share one universal LED-feedback map, so no physical controller was verified.

- **Pad LEDs**: Note On on the feedback channel for notes **36–43** (Pad Map 1) with velocity **127 = on** and **0 = off**. Pad 1–8 LED state follows the profile’s mapped action where an on/off state exists:
  - `stem.toggleMute:*` — lit when that stem is muted.
  - `loop.toggle:N` — lit when a loop is active and its length matches N beats (±0.1 beat); `loop.toggle:custom` — lit when any loop is active.
  - `reverse.toggle` — lit when reverse is on; `vocal.iso` / `instrumental` — lit while that isolate mode is active.
  - `sample.capture` — lit while capture arm mode is on; `sample.trigger:N` — lit when sample slot N holds a captured sample.
  - `transport.togglePlay` — lit while playing; `transport.toggleRecord` — lit while recording; `transport.toggleLoop` — lit when a loop is active.
  - Other actions (samples trigger flashes, profile switches, etc.) show off unless a state callback defines them. Pads are not lit by incoming held notes.
- **Knob LEDs**: For each knob 1–8 mapped to a continuous action, the app sends **CC = the knob’s source CC** (a Learn override CC if present, otherwise the LX25+ knob CC for the explicit or detected hardware preset; Universal MIDI knobs without an override are skipped) with value `round(current action value × 127)`.
- **Transport playback indicator**: **CC 106** with value **127** while playing, **0** while paused/stopped, on the feedback channel.
- Messages are diffed against a cache; only changed pad notes, knob values or transport state are sent. The cache is reset on profile/preset/action/output/channel changes, panic, config import and as needed so states re-sync. Turning LED feedback off sends Note On velocity 0 for all eight pad LED notes and transport CC 0 before stopping.

### MIDI clock and transport sync

With a MIDI output selected and **MIDI clock + transport out** enabled:

- When play starts from the top (source position ≤ 0.06 s), the app sends **Start (0xFA)**.
- When play resumes from a non-zero position, it sends **Song Position Pointer (0xF2, sixteenth-note units = position × BPM/60 × 4)** followed by **Continue (0xFB)**.
- While playing it sends **MIDI Clock (0xF8)** at **24 pulses per quarter note** using the current effective BPM (engine BPM × tempo). Each tick is scheduled with drift compensation; changing BPM reschedules the clock.
- On pause/stop, output/feedback changes that stop clocking, and panic, it sends **Stop (0xFC)**.
- Clock output is **output only**; there is no MIDI clock input/follow, no MTC, and no mid-play SPP update on seeks. Clock accuracy follows browser/desktop timers and is not sample-accurate. The app synchronizes on engine transport/loop/rate/grid/track events and polls every ~80 ms in the animation frame; keep the desktop app in the foreground/background audio enabled for best timing.

### Panic-safe output and the simulated path

The **Panic** action (MIDI button, window blur/visibility/hide, input disconnect/profile switch, or CC 120/121/123) also sends output cleanup when an output is selected: **Note Off for every active output feedback note**, **CC 123 All Notes Off**, **CC 120 All Sound Off**, **CC 64 sustain off**, **pitch bend centre (0xE0 0x00 0x40)**, and **MIDI Stop** if the clock is running. The active-note tracker follows every Note On/Note Off sent (including LED notes), and LED feedback re-syncs after panic on the next poll. This protects external gear from stuck notes; channel-level messages use the feedback channel.

**Simulated output (record only)** records every would-be output message in the **MIDI OUT** log in Diagnostics without opening or sending to hardware. This is the testable path for LED/clock/panic behavior with no controller attached; the log labels entries as simulated or not delivered and can be cleared.

## Desktop audio routing (no fake loopback)

Pocket Remix Studio outputs through Chromium/Web Audio to the **OS default audio output**; it does not bundle an audio driver, ASIO bridge, virtual cable or loopback device.

- **Windows 11:** For recording other apps or routing remixes into OBS/Discord, install **Voicemeeter** (or Voicemeeter Banana/Potato) and set Windows’ default playback to a Voicemeeter input; **MIDI → Desktop & audio → Open Sound Settings** opens Windows Sound settings. The app has no Voicemeeter API integration; routing is done by Windows/Voicemeeter.
- **Linux (Zorin/Ubuntu):** Audio goes through Chromium to **PipeWire**, **PulseAudio** or **ALSA** depending on the desktop’s setup. **Open Sound Settings** tries `pavucontrol`, `pwvucontrol`, `gnome-control-center sound`, then KDE `systemsettings`; install one of these if none is found. Use `pavucontrol`/`qpwgraph`/`helvum` to route the app’s playback to another device or stream. `alsamixer` remains available for ALSA levels.
- **iPhone PWA:** audio follows the iOS route (speaker/wired/Bluetooth/USB). Bluetooth adds codec latency; pad and quantized actions stay musical, but direct sampler keys feel delayed.
- The desktop **Detected audio outputs** list comes from the browser media-device API; labels can be blank until the app has audio permission. Use **Refresh Outputs** after granting audio permission or changing devices.
- USB audio interfaces work as system outputs; there is no exclusive WASAPI/ASIO mode in the app.

## One-click local neural server (desktop only)

**MIDI → Desktop & audio**:

- **Install Server Prerequisites** copies the bundled `server/` scripts into the app’s user-data folder, then runs `install_windows.ps1 -NoPause` (PowerShell) or `install_linux.sh` (bash) with live log output. It creates a `.venv` and downloads PyTorch, Demucs and FastAPI. **Python 3.10–3.12 and (recommended) FFmpeg are separate system prerequisites**; PyTorch/model weights are not bundled.
- **Start Local Server** launches `.venv` Python `main.py` on `http://127.0.0.1:8000`, fills the server URL automatically, waits for `/api/health`, and loads the server music library. **Stop Server** sends SIGTERM/taskkill. **Open Server Folder** opens the workspace (`<userData>/server`, with `Music/` and cached stems under `data/`).
- The first start imports PyTorch/Demucs and can take 10–40 seconds; watch the **Local server log**.
- The PWA on an iPhone still needs an HTTPS route to the PC (Tailscale `tailscale serve --bg 8000`, Cloudflare Tunnel, or a trusted certificate) because an HTTPS page cannot call plain `http://pc-ip:8000`. Inside the desktop app, `http://127.0.0.1:8000` is already a secure context and works directly.
- The desktop server listens on `127.0.0.1` only (not the LAN). Use the manual `run_linux.sh` / `run_windows.ps1` or `PRS_HOST=0.0.0.0` if you need phone access.
- The desktop workspace lives in user data, not next to the installed app; the server cannot be run on the iPhone.

## Troubleshooting quick table

| Symptom | Try |
| --- | --- |
| No MIDI input listed | Enable MIDI, allow the browser permission, tap Refresh, reconnect USB, close other MIDI apps. The desktop app auto-grants MIDI. |
| Pads work, knobs map to the wrong functions | Your LX25+ may be on a different user preset; pick **Preset 1/4/5** or Learn each knob. |
| Pads work, transport buttons do nothing | The factory transport CCs vary; Learn each transport row or map to the six transport logical controls. |
| A stem toggles twice or actions fire unexpectedly | Check for two inputs selected/connected? Only one input is listened to at a time by the app; disconnect unused network MIDI/virtual ports and reselect the LX25+. Check Learn overrides in the mapping editor. |
| Note hangs after unplug/switch | Press **Panic** or wait 20 s; the stuck-note guard also fires on blur/disconnect. |
| Virtual keys silent | The sampler needs a launched studio (Launch Studio) and an AudioContext running; load the demo or a track and keep the window focused. Without a captured sample it uses the built-in synth. |
| Knob turns change values too fast or jump | If your preset sends endless/relative encoders, set **Knob encoder mode** to the matching relative convention. For absolute knobs and the fader, enable **Soft takeover**. The Input monitor shows relative deltas and pickup state. |
| MIDI Learn captures the wrong message | Tap Learn again; the next useful message (CC/note/bend/pressure/program) wins. For the keyboard zone, press a white-key note. |
| Desktop app opens blank | Make sure the build includes `index.html`, `css/`, `js/` and `desktop/` in app files; the app uses the secure `prs://app/index.html` protocol, not `file://`. |

## Not implemented (honest limits)

- Physical LX25+ hardware verification (no unit available).
- Physical validation of the v2.3.0 Project/scene MIDI actions and their pad LED feedback (tested with simulated/virtual controls only).
- Physical validation of the v2.4.0 iOS Core MIDI fallback (input, hot-plug, MIDI Out feedback/clock) and the iOS shell’s background/Now Playing behaviour; the shell was compile-checked in CI and bridge-tested with a mocked host only.
- NRPN, 14-bit CC pairs, MPE, SysEx, MIDI clock input/follow and MTC sync, mid-play Song Position updates on seeks, MIDI Out mirroring of played notes/pads beyond LED/CC/clock feedback, motorized fader support and configurable relative sensitivity (each relative detent is one CC-scale step).
- General played-note MIDI Out mirroring; output feedback is limited to pad/knob LEDs, the transport play indicator and clock/transport messages.
- More than one input at a time (the app listens to one selected input; auto-connect prefers the LX25+).
- Per-stem MIDI pitch bend; pitch bend affects sampler voices only by default (assignable via Learn to other actions with the action dropdown, but value semantics are continuous 0–1 for non-pitch actions).
