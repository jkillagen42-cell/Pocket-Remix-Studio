"""Live audio input prototype for the optional local PC server.

All capture is free and local: no paid APIs, accounts or cloud services.
Backends are optional and only used when installed:

- Windows: PyAudioWPatch (MIT) WASAPI loopback devices (speakers/headphones).
- Linux: PulseAudio/PipeWire monitor sources through ``pactl`` + ``parec``.
- Everywhere: a deterministic 220/330 Hz stereo test tone at 48 kHz.

The iPhone PWA opens ``/ws/live`` and receives a JSON hello followed by raw
s16le stereo blocks (100 ms each). See docs/LIVE_INPUT_RESEARCH.md for limits.
"""
from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import math
import platform
import shutil
import struct
import subprocess
import time
from typing import Any, Iterator, Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

# `live_stems` sits beside this file; tests load both modules by path.
import sys as _sys
from pathlib import Path as _Path
_LIVE_DIR = str(_Path(__file__).resolve().parent)
if _LIVE_DIR not in _sys.path:
    _sys.path.insert(0, _LIVE_DIR)

LIVE_SAMPLE_RATE = 48000
LIVE_CHANNELS = 2
LIVE_BLOCK_FRAMES = 4800  # 100 ms of stereo 48 kHz audio
LIVE_FRAME_BYTES = LIVE_CHANNELS * 2
LIVE_BLOCK_BYTES = LIVE_BLOCK_FRAMES * LIVE_FRAME_BYTES
LIVE_BLOCK_SECONDS = LIVE_BLOCK_FRAMES / LIVE_SAMPLE_RATE
LIVE_SOURCE_TONE = "tone"


def _has_module(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def live_capabilities() -> dict[str, Any]:
    """Report installed capture backends without opening any audio device."""
    system = platform.system().lower()
    backends = {
        "pyaudiowpatch": _has_module("pyaudiowpatch"),
        "demucs": _has_module("demucs"),
        "torch": _has_module("torch"),
        "sounddevice": _has_module("sounddevice"),
        "capture_system_or_process_audio": _has_module("capture_system_or_process_audio"),
        "pactl": bool(shutil.which("pactl")),
        "parec": bool(shutil.which("parec")),
        "pw_record": bool(shutil.which("pw-record")),
    }
    notes: list[str] = []
    if system == "windows":
        if backends["pyaudiowpatch"]:
            notes.append("PyAudioWPatch can capture WASAPI loopback (speaker) devices.")
        else:
            notes.append("Install PyAudioWPatch (MIT) for WASAPI loopback capture: pip install PyAudioWPatch")
        notes.append("Voicemeeter (donationware) virtual outputs also appear as WASAPI loopback devices.")
    elif system == "linux":
        if backends["pactl"] and backends["parec"]:
            notes.append("PulseAudio/PipeWire monitor sources can be captured with pactl + parec.")
        else:
            notes.append("Install pulseaudio-utils (pactl/parec) or pipewire-pulse to capture a monitor source.")
        notes.append("On Bluetooth headsets a microphone stream can switch PipeWire to HFP; adjust with wpctl if needed.")
    else:
        notes.append("Only the generated test tone is available on this platform in the prototype.")
    notes.append("The test tone source works everywhere and needs no audio device.")
    return {
        "platform": system,
        "python": platform.python_version(),
        "backends": backends,
        "notes": notes,
    }


def stream_plan(segment_s: float = 7.8, overlap: float = 0.25) -> dict[str, Any]:
    """Real-time chunk plan for Demucs-style separation.

    Demucs HT models accept at most 7.8 s segments; overlap 0.25 means only
    (1 - overlap) of each inference is new audio, so continuous real time
    needs an inference RTF below (1 - overlap). Pure maths for docs/benchmarks.
    """
    try:
        seg = float(segment_s)
    except (TypeError, ValueError):
        seg = 7.8
    try:
        ov = float(overlap)
    except (TypeError, ValueError):
        ov = 0.25
    seg = max(0.5, min(7.8, seg or 7.8))
    ov = max(0.0, min(0.9, ov))
    hop = seg * (1.0 - ov)
    return {
        "segmentSeconds": round(seg, 3),
        "overlap": round(ov, 3),
        "hopSeconds": round(hop, 3),
        "realtimeRtfBelow": round((hop / seg) if seg else 0.0, 3),
        "blocksPerSecond": round(1.0 / hop, 3) if hop > 0 else 0.0,
    }


def _pcm16(value: float) -> int:
    return max(-32768, min(32767, int(round(value * 32767))))


def tone_block(start_frame: int, frames: int = LIVE_BLOCK_FRAMES, rate: int = LIVE_SAMPLE_RATE) -> bytes:
    """Deterministic authorized test audio: 220 Hz left, 330 Hz right, with a soft 2 Hz pulse envelope."""
    start = max(0, int(start_frame))
    count = max(0, int(frames))
    sr = max(8000, int(rate))
    out = bytearray(count * 4)
    for i in range(count):
        t = (start + i) / sr
        pulse = 0.05 * (max(0.0, math.sin(2.0 * math.pi * 2.0 * t)) ** 12)
        left = 0.12 * math.sin(2.0 * math.pi * 220.0 * t) + pulse
        right = 0.12 * math.sin(2.0 * math.pi * 330.0 * t) + pulse
        struct.pack_into("<hh", out, i * 4, _pcm16(left), _pcm16(right))
    return bytes(out)


def _next_or_none(iterator: Iterator[bytes]) -> Optional[bytes]:
    try:
        return next(iterator)
    except StopIteration:
        return None


def _iter_tone(blocks: int = 0) -> Iterator[bytes]:
    total = int(blocks or 0)
    sent = 0
    frame = 0
    while total <= 0 or sent < total:
        yield tone_block(frame, LIVE_BLOCK_FRAMES, LIVE_SAMPLE_RATE)
        frame += LIVE_BLOCK_FRAMES
        sent += 1


def _iter_wasapi_loopback(device_index: int) -> Iterator[bytes]:
    try:
        import pyaudiowpatch as pyaudio  # type: ignore
    except Exception as exc:  # pragma: no cover - depends on the local PC
        raise RuntimeError("PyAudioWPatch is not installed. Run: pip install PyAudioWPatch") from exc
    manager = pyaudio.PyAudio()
    stream = None
    try:
        info = manager.get_device_info_by_index(int(device_index))
        channels = int(info.get("maxInputChannels") or 0)
        if channels < 1:
            raise RuntimeError("The WASAPI loopback device has no input channels.")
        from live_stems import mono_to_stereo_pcm16
        stream = manager.open(
            format=pyaudio.paInt16,
            channels=channels,
            rate=LIVE_SAMPLE_RATE,
            input=True,
            input_device_index=int(device_index),
            frames_per_buffer=LIVE_BLOCK_FRAMES,
        )
        while True:
            try:
                data = stream.read(LIVE_BLOCK_FRAMES, exception_on_overflow=False)
            except Exception:
                data = stream.read(LIVE_BLOCK_FRAMES)
            if data:
                yield mono_to_stereo_pcm16(data) if channels == 1 else data
    finally:
        if stream is not None:
            with contextlib.suppress(Exception):
                stream.stop_stream()
                stream.close()
        with contextlib.suppress(Exception):
            manager.terminate()


def _iter_pulse_monitor(name: str) -> Iterator[bytes]:
    parec = shutil.which("parec")
    if not parec:
        raise RuntimeError("parec is missing. Install pulseaudio-utils (or pipewire-pulse).")
    command = [
        parec,
        "--raw",
        "--format=s16le",
        f"--rate={LIVE_SAMPLE_RATE}",
        f"--channels={LIVE_CHANNELS}",
        f"--device={name}",
    ]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        assert process.stdout is not None
        while True:
            data = process.stdout.read(LIVE_BLOCK_BYTES)
            if not data or len(data) < LIVE_BLOCK_BYTES:
                break
            yield data
    finally:
        with contextlib.suppress(Exception):
            process.terminate()
            process.wait(timeout=2)


def _pulse_sources() -> list[dict[str, Any]]:
    pactl = shutil.which("pactl")
    if not pactl:
        return []
    sources: list[dict[str, Any]] = []
    try:
        result = subprocess.run(
            [pactl, "list", "short", "sources"],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
    except Exception:
        return []
    for line in (result.stdout or "").splitlines():
        parts = line.split("\t")
        if len(parts) < 2:
            parts = line.split()
        if len(parts) < 2:
            continue
        name = parts[1].strip()
        if not name:
            continue
        is_monitor = name.endswith(".monitor") or "monitor" in name.lower()
        sources.append(
            {
                "id": f"pulse:{name}",
                "kind": "pulse_monitor" if is_monitor else "pulse_source",
                "name": name,
                "detail": "system output monitor" if is_monitor else "audio input",
                "loopback": is_monitor,
                "available": True,
            }
        )
    return sources


def _wasapi_sources() -> list[dict[str, Any]]:
    try:
        import pyaudiowpatch as pyaudio  # type: ignore
    except Exception:
        return []
    sources: list[dict[str, Any]] = []
    try:
        with pyaudio.PyAudio() as manager:
            for info in manager.get_loopback_device_info_generator():
                index = int(info.get("index", -1))
                if index < 0:
                    continue
                sources.append(
                    {
                        "id": f"wasapi:{index}",
                        "kind": "wasapi_loopback",
                        "name": str(info.get("name") or f"WASAPI loopback {index}"),
                        "detail": (
                            f"{int(info.get('maxInputChannels') or 0)} ch · "
                            f"{int(info.get('defaultSampleRate') or 0)} Hz"
                        ),
                        "index": index,
                        "loopback": True,
                        "available": True,
                    }
                )
    except Exception:
        return sources
    return sources


def list_live_sources() -> list[dict[str, Any]]:
    sources: list[dict[str, Any]] = [
        {
            "id": LIVE_SOURCE_TONE,
            "kind": "test_tone",
            "name": "Test tone · 220 Hz / 330 Hz stereo",
            "detail": "generated 48 kHz s16le, no audio device needed",
            "loopback": False,
            "available": True,
        }
    ]
    if platform.system().lower() == "windows":
        sources.extend(_wasapi_sources())
    sources.extend(_pulse_sources())
    return sources


def live_source_iterator(source: str = LIVE_SOURCE_TONE, blocks: int = 0) -> Iterator[bytes]:
    value = str(source or LIVE_SOURCE_TONE)
    if value == LIVE_SOURCE_TONE:
        return _iter_tone(blocks)
    if value.startswith("wasapi:"):
        return _iter_wasapi_loopback(int(value.split(":", 1)[1]))
    if value.startswith("pulse:"):
        return _iter_pulse_monitor(value.split(":", 1)[1])
    raise ValueError(f"Unknown live source: {value}")


async def stream_live(
    websocket: WebSocket,
    source: str = LIVE_SOURCE_TONE,
    *,
    blocks: int = 0,
    pace: bool = True,
    mode: str = "mix",
    separator: str = "auto",
    segment: float = 7.8,
    overlap: float = 0.25,
) -> None:
    if str(mode).lower() == "stems":
        from live_stems import stream_stems

        await stream_stems(
            websocket,
            source,
            blocks=blocks,
            segment=segment,
            overlap=overlap,
            separator_kind=separator,
            pace=pace,
        )
        return
    await websocket.accept()
    await websocket.send_json(
        {
            "type": "hello",
            "source": source,
            "format": "s16le",
            "sampleRate": LIVE_SAMPLE_RATE,
            "channels": LIVE_CHANNELS,
            "blockFrames": LIVE_BLOCK_FRAMES,
            "blockSeconds": round(LIVE_BLOCK_SECONDS, 4),
            "note": "Pocket Remix Studio live input prototype; audio is generated locally or captured on this PC.",
        }
    )
    iterator: Optional[Iterator[bytes]] = None
    sent = 0
    try:
        iterator = live_source_iterator(source, blocks)
        loop = asyncio.get_running_loop()
        next_time = time.monotonic()
        total = int(blocks or 0)
        while total <= 0 or sent < total:
            block = await loop.run_in_executor(None, _next_or_none, iterator)
            if block is None:
                break
            await websocket.send_bytes(block)
            sent += 1
            if pace:
                next_time += LIVE_BLOCK_SECONDS
                delay = next_time - time.monotonic()
                if delay > 0:
                    await asyncio.sleep(delay)
                elif delay < -1.0:
                    next_time = time.monotonic()
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception as exc:
        with contextlib.suppress(Exception):
            await websocket.send_json({"type": "error", "message": str(exc)})
    finally:
        if iterator is not None and hasattr(iterator, "close"):
            with contextlib.suppress(Exception):
                iterator.close()
        with contextlib.suppress(Exception):
            await websocket.close()


live_router = APIRouter()


@live_router.get("/api/live/sources")
async def live_sources() -> dict[str, Any]:
    return {
        "sample_rate": LIVE_SAMPLE_RATE,
        "channels": LIVE_CHANNELS,
        "block_frames": LIVE_BLOCK_FRAMES,
        "format": "s16le",
        "stream_path": "/ws/live",
        "plan": stream_plan(),
        "capabilities": live_capabilities(),
        "sources": list_live_sources(),
    }


@live_router.post("/api/live/benchmark")
async def live_benchmark(
    model: str = "htdemucs", device: str = "cuda", segment: float = 7.0, chunks: int = 2
) -> dict[str, Any]:
    from live_stems import benchmark_live

    return await asyncio.get_running_loop().run_in_executor(
        None, benchmark_live, model, device, segment, max(1, min(3, int(chunks or 2)))
    )


@live_router.websocket("/ws/live")
async def live_ws(websocket: WebSocket) -> None:
    params = websocket.query_params
    source = params.get("source", LIVE_SOURCE_TONE) or LIVE_SOURCE_TONE
    try:
        blocks = max(0, int(params.get("blocks", "0") or 0))
    except (TypeError, ValueError):
        blocks = 0
    try:
        segment = float(params.get("segment", "7.8") or 7.8)
    except (TypeError, ValueError):
        segment = 7.8
    try:
        overlap = float(params.get("overlap", "0.25") or 0.25)
    except (TypeError, ValueError):
        overlap = 0.25
    await stream_live(
        websocket,
        source,
        blocks=blocks,
        mode=params.get("mode", "mix") or "mix",
        separator=params.get("separator", "auto") or "auto",
        segment=segment,
        overlap=overlap,
        pace=params.get("pace", "1") != "0",
    )
