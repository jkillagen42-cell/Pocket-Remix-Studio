"""Live four-stem streaming (prototype) for the optional local PC server.

Reuses the Demucs server: a source iterator from live_input.py, Demucs htdemucs
via ``demucs.api.Separator.separate_tensor`` in 7.8 s windows with overlap-add
crossfades, streamed as 8-channel s16le PCM (vocals, drums, bass and other,
stereo each) to the PWA's existing four-stem mixer chain.

``separator="smoke"`` is a tiny pure-Python band split used only for protocol
tests and demos without Demucs. It is not AI and not production quality.

No paid APIs, accounts or cloud processing: audio stays on your PC and LAN.
"""
from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import math
import struct
import time
from typing import Any, Iterator, Optional

from fastapi import WebSocket, WebSocketDisconnect

# `live_input` sits beside this file; tests load both modules by path.
import sys as _sys
from pathlib import Path as _Path
_LIVE_DIR = str(_Path(__file__).resolve().parent)
if _LIVE_DIR not in _sys.path:
    _sys.path.insert(0, _LIVE_DIR)

STEM_RATE = 48000
STEM_CHANNELS = 2
STEM_NAMES = ("vocals", "drums", "bass", "other")
STEM_OUT_CHANNELS = STEM_CHANNELS * len(STEM_NAMES)  # 8
BLOCK_FRAMES = 4800  # 100 ms
FRAME_BYTES_STEREO = STEM_CHANNELS * 2
FRAME_BYTES_OUT = STEM_OUT_CHANNELS * 2
BLOCK_BYTES = BLOCK_FRAMES * FRAME_BYTES_OUT


def _has_module(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def mono_to_stereo_pcm16(data: bytes) -> bytes:
    """Duplicate mono s16le samples into interleaved stereo s16le."""
    count = len(data) // 2
    out = bytearray(count * 4)
    for i in range(count):
        (left,) = struct.unpack_from("<h", data, i * 2)
        struct.pack_into("<hh", out, i * 4, left, left)
    return bytes(out)


def chunk_plan(segment_s: float = 7.8, overlap: float = 0.25, rate: int = STEM_RATE) -> dict[str, Any]:
    """Frames for overlap-add streaming (HT Demucs accepts at most 7.8 s windows)."""
    try:
        seg = float(segment_s)
    except (TypeError, ValueError):
        seg = 7.8
    try:
        ov = float(overlap)
    except (TypeError, ValueError):
        ov = 0.25
    seg = max(0.2, min(7.8, seg or 7.8))
    ov = max(0.0, min(0.9, ov))
    segment_frames = max(1, int(round(seg * rate)))
    overlap_frames = min(segment_frames // 2, max(0, int(round(segment_frames * ov))))
    hop_frames = segment_frames - overlap_frames
    return {
        "segmentSeconds": round(segment_frames / rate, 3),
        "overlap": round(overlap_frames / segment_frames, 3) if segment_frames else 0.0,
        "segmentFrames": segment_frames,
        "overlapFrames": overlap_frames,
        "hopFrames": hop_frames,
        "hopSeconds": round(hop_frames / rate, 3),
        "realtimeRtfBelow": round(hop_frames / segment_frames, 3) if segment_frames else 0.0,
    }


def crossfade_stems_pcm16(tail: bytes, head: bytes, overlap_frames: int) -> bytes:
    """Linear crossfade of the previous withheld tail into the new chunk head (8-channel s16le)."""
    frames = max(0, int(overlap_frames))
    if frames == 0:
        return b""
    usable = min(frames, len(tail) // FRAME_BYTES_OUT, len(head) // FRAME_BYTES_OUT)
    out = bytearray(usable * FRAME_BYTES_OUT)
    for i in range(usable):
        weight = (i + 0.5) / usable
        base = i * FRAME_BYTES_OUT
        for c in range(STEM_OUT_CHANNELS):
            (a,) = struct.unpack_from("<h", tail, base + c * 2)
            (b,) = struct.unpack_from("<h", head, base + c * 2)
            value = max(-32768, min(32767, int(round(a * (1.0 - weight) + b * weight))))
            struct.pack_into("<h", out, base + c * 2, value)
    return bytes(out)


def smoke_separate_pcm16(stereo: bytes) -> bytes:
    """Pure-Python band split for protocol tests; not AI and not production quality."""
    frames = len(stereo) // FRAME_BYTES_STEREO
    out = bytearray(frames * FRAME_BYTES_OUT)
    dt = 1.0 / STEM_RATE

    def coef(fc: float) -> float:
        rc = 1.0 / (2.0 * math.pi * fc)
        return dt / (rc + dt)

    a120, a300, a3000, a2000 = coef(120.0), coef(300.0), coef(3000.0), coef(2000.0)
    state = [[0.0, 0.0, 0.0, 0.0] for _ in range(STEM_CHANNELS)]
    for i in range(frames):
        for ch in range(STEM_CHANNELS):
            (raw,) = struct.unpack_from("<h", stereo, i * FRAME_BYTES_STEREO + ch * 2)
            sample = raw / 32768.0
            s = state[ch]
            s[0] += a120 * (sample - s[0])
            s[1] += a300 * (sample - s[1])
            s[2] += a3000 * (sample - s[2])
            s[3] += a2000 * (sample - s[3])
            bass = s[0] * 0.9
            vocals = (s[2] - s[1]) * 0.5
            drums = (sample - s[3]) * 0.35
            other = sample - bass - vocals - drums
            for k, value in enumerate((vocals, drums, bass, other)):
                packed = max(-32768, min(32767, int(round(value * 32767))))
                struct.pack_into("<h", out, i * FRAME_BYTES_OUT + k * 4 + ch * 2, packed)
    return bytes(out)


class FrameReader:
    """Read exact s16le stereo frame counts from an iterator of PCM blocks."""

    def __init__(self, iterator: Iterator[bytes]):
        self._iterator = iterator
        self._buffer = bytearray()
        self._ended = False

    def read(self, frames: int) -> Optional[bytes]:
        need = max(0, int(frames)) * FRAME_BYTES_STEREO
        while len(self._buffer) < need:
            if self._ended:
                return None
            try:
                block = next(self._iterator)
            except StopIteration:
                self._ended = True
                break
            if block:
                self._buffer.extend(block)
        data = bytes(self._buffer[:need])
        del self._buffer[:need]
        return data

    def close(self) -> None:
        close = getattr(self._iterator, "close", None)
        if callable(close):
            with contextlib.suppress(Exception):
                close()


def _make_separator(model: str, device: str, overlap: float):
    import torch
    from demucs.api import Separator

    resolved = device if device else ("cuda" if torch.cuda.is_available() else "cpu")
    if resolved.startswith("cuda") and not torch.cuda.is_available():
        resolved = "cpu"
    return Separator(model=model, device=resolved, shifts=1, overlap=overlap, split=False, segment=None)


def _demucs_separate(stereo: bytes, separator: Any) -> bytes:
    import numpy as np
    import torch

    frames = len(stereo) // FRAME_BYTES_STEREO
    if frames <= 0:
        return b""
    pcm = np.frombuffer(stereo, dtype="<i2").astype("float32") / 32768.0
    wav = torch.from_numpy(pcm.reshape(frames, 2).T.copy())
    _, stems = separator.separate_tensor(wav, sr=STEM_RATE)
    out = np.zeros((frames, STEM_OUT_CHANNELS), dtype="float32")
    for index, name in enumerate(STEM_NAMES):
        source = stems.get(name)
        if source is None:
            continue
        data = source.detach().cpu().to(torch.float32).numpy()
        if data.shape[0] == 1:
            data = np.repeat(data, 2, axis=0)
        out[:, index * 2] = data[0][:frames]
        out[:, index * 2 + 1] = data[1][:frames]
    return (np.clip(out, -1.0, 1.0) * 32767.0).round().astype("<i2").tobytes()


def benchmark_live(model: str = "htdemucs", device: str = "cuda", segment: float = 7.0, chunks: int = 2) -> dict[str, Any]:
    """One-tap PC benchmark (Demucs required; returns available=False without it)."""
    plan = chunk_plan(segment, 0.25)
    if not (_has_module("torch") and _has_module("demucs") and _has_module("numpy")):
        return {"available": False, "error": "Demucs/torch are not installed on this PC server.", "plan": plan}
    try:
        import numpy as np
        import torch

        separator = _make_separator(model, device, 0.25)
        rate = int(separator.samplerate)
        seconds = min(7.8, plan["segmentSeconds"])
        frames = max(1, int(round(seconds * rate)))
        t = np.arange(frames, dtype=np.float32) / rate
        wav_np = np.zeros((2, frames), dtype=np.float32)
        wav_np[0] = 0.1 * np.sin(2 * np.pi * 220.0 * t)
        wav_np[1] = 0.1 * np.sin(2 * np.pi * 330.0 * t)
        gpu = device.startswith("cuda") and torch.cuda.is_available()
        wav = torch.from_numpy(wav_np).to("cuda" if gpu else "cpu")
        separator.separate_tensor(wav, sr=rate)
        if gpu:
            torch.cuda.synchronize()
        timings: list[float] = []
        peak = 0.0
        for _ in range(max(1, int(chunks))):
            if gpu:
                torch.cuda.synchronize()
                torch.cuda.reset_peak_memory_stats()
            started = time.perf_counter()
            separator.separate_tensor(wav, sr=rate)
            if gpu:
                torch.cuda.synchronize()
            timings.append(time.perf_counter() - started)
            if gpu:
                peak = max(peak, torch.cuda.max_memory_allocated() / 1e6)
        average = sum(timings) / len(timings)
        rtf = average / seconds
        return {
            "available": True,
            "model": model,
            "device": "cuda" if gpu else "cpu",
            "gpu": torch.cuda.get_device_name(0) if gpu else "cpu",
            "chunks": len(timings),
            "segmentSeconds": round(seconds, 3),
            "averageChunkSeconds": round(average, 3),
            "realTimeFactor": round(rtf, 3),
            "peakGpuMemoryMb": round(peak, 1),
            "plan": plan,
            "continuousLiveFourStem": bool(plan["realtimeRtfBelow"] and rtf < plan["realtimeRtfBelow"]),
        }
    except Exception as exc:  # pragma: no cover - depends on the GPU PC
        return {"available": False, "error": str(exc), "plan": plan}


async def stream_stems(
    websocket: WebSocket,
    source: str = "tone",
    *,
    blocks: int = 0,
    segment: float = 7.8,
    overlap: float = 0.25,
    separator_kind: str = "auto",
    pace: bool = True,
    model: str = "htdemucs",
    device: str = "cuda",
) -> None:
    await websocket.accept()
    plan = chunk_plan(segment, overlap)
    kind = (separator_kind or "auto").lower()
    if kind == "auto":
        kind = "demucs" if (_has_module("torch") and _has_module("demucs") and _has_module("numpy")) else ""
    if kind not in ("demucs", "smoke"):
        await websocket.send_json(
            {
                "type": "hello",
                "mode": "stems",
                "stems": list(STEM_NAMES),
                "sampleRate": STEM_RATE,
                "channels": STEM_CHANNELS,
                "stemChannels": STEM_CHANNELS,
                "totalChannels": STEM_OUT_CHANNELS,
                "blockFrames": BLOCK_FRAMES,
                "format": "s16le",
                "chunkSeconds": plan["segmentSeconds"],
                "overlap": plan["overlap"],
                "source": source,
                "separator": "",
                "error": "Four-stem streaming needs Demucs on the PC server (pip install torch torchaudio demucs), or use stereo mix mode.",
            }
        )
        await websocket.send_json(
            {"type": "error", "message": "Demucs is not installed on the PC server; use mode=mix or install torch/torchaudio/demucs."}
        )
        with contextlib.suppress(Exception):
            await websocket.close()
        return

    await websocket.send_json(
        {
            "type": "hello",
            "mode": "stems",
            "stems": list(STEM_NAMES),
            "sampleRate": STEM_RATE,
            "channels": STEM_CHANNELS,
            "stemChannels": STEM_CHANNELS,
            "totalChannels": STEM_OUT_CHANNELS,
            "blockFrames": BLOCK_FRAMES,
            "format": "s16le",
            "chunkSeconds": plan["segmentSeconds"],
            "overlap": plan["overlap"],
            "source": source,
            "separator": kind,
            "latencyNote": "First audio arrives after one chunk plus inference; continuous while RTF is below hop/segment.",
        }
    )

    from live_input import live_source_iterator

    reader: Optional[FrameReader] = None
    output = bytearray()
    sent = 0
    total = max(0, int(blocks or 0))
    try:
        separator = None
        if kind == "demucs":
            separator = await asyncio.get_running_loop().run_in_executor(
                None, _make_separator, model, device, plan["overlap"]
            )
        reader = FrameReader(live_source_iterator(source))
        loop = asyncio.get_running_loop()
        input_tail = b""
        output_tail = b""
        first = True
        next_time: Optional[float] = None
        segment_frames = plan["segmentFrames"]
        overlap_frames = plan["overlapFrames"]
        hop_frames = plan["hopFrames"]
        while total <= 0 or sent < total:
            want = segment_frames if first else hop_frames
            stereo = await loop.run_in_executor(None, reader.read, want)
            if stereo is None or len(stereo) < want * FRAME_BYTES_STEREO:
                break
            chunk_input = stereo if first else input_tail + stereo
            if kind == "smoke":
                chunk_out = await loop.run_in_executor(None, smoke_separate_pcm16, chunk_input)
            else:
                chunk_out = await loop.run_in_executor(None, _demucs_separate, chunk_input, separator)
            if first:
                data = chunk_out[: hop_frames * FRAME_BYTES_OUT]
                output_tail = chunk_out[hop_frames * FRAME_BYTES_OUT :]
            else:
                head = chunk_out[: overlap_frames * FRAME_BYTES_OUT]
                blended = await loop.run_in_executor(
                    None, crossfade_stems_pcm16, output_tail, head, overlap_frames
                )
                data = blended + chunk_out[overlap_frames * FRAME_BYTES_OUT : hop_frames * FRAME_BYTES_OUT]
                output_tail = chunk_out[hop_frames * FRAME_BYTES_OUT :]
            if overlap_frames > 0:
                input_tail = chunk_input[hop_frames * FRAME_BYTES_STEREO :]
            output.extend(data)
            first = False
            while len(output) >= BLOCK_BYTES and (total <= 0 or sent < total):
                block = bytes(output[:BLOCK_BYTES])
                del output[:BLOCK_BYTES]
                await websocket.send_bytes(block)
                sent += 1
                if pace:
                    if next_time is None:
                        next_time = time.monotonic()
                    next_time += BLOCK_FRAMES / STEM_RATE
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
        if reader is not None:
            reader.close()
        with contextlib.suppress(Exception):
            await websocket.close()
