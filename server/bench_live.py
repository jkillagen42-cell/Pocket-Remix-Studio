#!/usr/bin/env python3
"""Benchmark chunked four-stem separation for live input on this PC.

Free and local: uses a generated authorized test signal (no audio files,
accounts or cloud). Demucs/torch are optional imports; the real-time factor
(RTF) decides whether continuous live four-stem streaming is possible.

Examples:
  python server/bench_live.py --chunks 3 --model htdemucs --device cuda
  python server/bench_live.py --chunks 2 --segment 7 --overlap 0.25 --json bench.json

Continuous live separation with 7.8 s segments and 25% overlap only replaces
5.85 s of audio per inference, so it needs RTF < 0.75 (each 7.8 s chunk
separated in under 5.85 s). Run this on the RTX 3060 Ti / RTX 2070 PC with
Demucs installed (pip install torch torchaudio demucs) and read the JSON
result. Nothing is uploaded.
"""
from __future__ import annotations

import argparse
import json
import platform
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from live_input import stream_plan, tone_block  # noqa: E402


def _tone_tensor(seconds: float, rate: int, device: str):
    import numpy as np
    import torch

    frames = max(1, int(round(seconds * rate)))
    raw = tone_block(0, frames, rate)
    data = np.frombuffer(raw, dtype="<i2").astype("float32") / 32768.0
    wav = torch.from_numpy(data.reshape(frames, 2).T.copy()).to(device)
    return wav


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Benchmark live chunk separation on this PC with a generated test tone."
    )
    parser.add_argument("--chunks", type=int, default=3)
    parser.add_argument("--segment", type=float, default=7.0, help="chunk length in seconds (HT models max 7.8)")
    parser.add_argument("--overlap", type=float, default=0.25)
    parser.add_argument("--model", default="htdemucs")
    parser.add_argument("--device", default="cuda")
    parser.add_argument("--warmup", type=int, default=1)
    parser.add_argument("--json", default="")
    args = parser.parse_args()

    plan = stream_plan(min(7.8, args.segment), args.overlap)
    try:
        import torch
        from demucs.api import Separator
    except Exception as exc:
        print(json.dumps({"error": f"Demucs/torch are not installed: {exc}", "plan": plan}, indent=2))
        return 2

    device = args.device
    if device.startswith("cuda") and not torch.cuda.is_available():
        print("CUDA is not available; falling back to CPU (slower).", file=sys.stderr)
        device = "cpu"
    separator = Separator(
        model=args.model,
        device=device,
        shifts=1,
        overlap=args.overlap,
        split=False,
        segment=None,
    )
    rate = int(separator.samplerate)
    limit = 7.8 if "htdemucs" in args.model else 60.0
    segment = min(limit, max(1.0, float(args.segment)))
    wav = _tone_tensor(segment, rate, device)

    if args.warmup > 0:
        separator.separate_tensor(wav, sr=rate)
        if device.startswith("cuda"):
            torch.cuda.synchronize()

    timings: list[float] = []
    peak_mb = 0.0
    for index in range(max(1, args.chunks)):
        if device.startswith("cuda"):
            torch.cuda.synchronize()
            torch.cuda.reset_peak_memory_stats()
        started = time.perf_counter()
        _, stems = separator.separate_tensor(wav, sr=rate)
        if device.startswith("cuda"):
            torch.cuda.synchronize()
        elapsed = time.perf_counter() - started
        timings.append(elapsed)
        if device.startswith("cuda"):
            peak_mb = max(peak_mb, torch.cuda.max_memory_allocated() / 1e6)
        print(
            f"chunk {index + 1}/{args.chunks}: {elapsed:.3f} s for {segment:.2f} s audio "
            f"({elapsed / segment:.3f}x real time) · {len(stems)} stems"
        )

    total = sum(timings)
    per_chunk = total / len(timings)
    rtf = per_chunk / segment
    gpu_name = ""
    if device.startswith("cuda") and torch.cuda.is_available():
        gpu_name = torch.cuda.get_device_name(0)
    summary = {
        "model": args.model,
        "device": device,
        "gpu": gpu_name or platform.processor() or "cpu",
        "chunks": len(timings),
        "segmentSeconds": segment,
        "sampleRate": rate,
        "chunkSeconds": [round(t, 3) for t in timings],
        "averageChunkSeconds": round(per_chunk, 3),
        "realTimeFactor": round(rtf, 3),
        "plan": plan,
        "continuousLiveFourStem": rtf < plan["realtimeRtfBelow"],
        "peakGpuMemoryMb": round(peak_mb, 1),
        "note": "Continuous live four-stem separation needs RTF below plan.realtimeRtfBelow (hop/segment).",
    }
    print(json.dumps(summary, indent=2))
    if args.json:
        Path(args.json).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
