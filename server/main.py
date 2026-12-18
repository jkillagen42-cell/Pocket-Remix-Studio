#!/usr/bin/env python3
"""
Pocket Remix Studio — optional local neural stem-separation server.

Windows/Linux, Python 3.10+, FastAPI + Meta Demucs (MIT licence).
Default model: htdemucs. One GPU job at a time so it fits 8 GB VRAM.
Audio never leaves the machine except for the initial model-weight download
and the direct connection from your iPhone over your network/tunnel.
"""
from __future__ import annotations

import asyncio
import contextlib
import hashlib
import importlib.metadata
import json
import mimetypes
import os
import re
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Local server modules sit beside this file (the tests load main.py by path).
import sys as _sys
_SERVER_DIR = str(Path(__file__).resolve().parent)
if _SERVER_DIR not in _sys.path:
    _sys.path.insert(0, _SERVER_DIR)
from live_input import live_router  # noqa: E402

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
APP_DIR = Path(__file__).resolve().parent
PROJECT_DIR = APP_DIR.parent
DATA_DIR = Path(os.getenv("PRS_DATA_DIR", str(APP_DIR / "data"))).expanduser().resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
CACHE_DIR = DATA_DIR / "cache"
MUSIC_DIR = Path(os.getenv("PRS_MUSIC_DIR", str(APP_DIR / "Music"))).expanduser().resolve()

MODEL = os.getenv("PRS_MODEL", "htdemucs").strip() or "htdemucs"
REQUESTED_DEVICE = os.getenv("PRS_DEVICE", "auto").strip() or "auto"
SEGMENT_RAW = os.getenv("PRS_SEGMENT", "7").strip()
SEGMENT: Optional[int] = int(SEGMENT_RAW) if SEGMENT_RAW else None
OVERLAP = float(os.getenv("PRS_OVERLAP", "0.25"))
SHIFTS = int(os.getenv("PRS_SHIFTS", "1"))
JOBS = int(os.getenv("PRS_JOBS", "0"))
MAX_UPLOAD_MB = int(os.getenv("PRS_MAX_UPLOAD_MB", "250"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
SERVE_PWA = os.getenv("PRS_SERVE_PWA", "1").strip().lower() not in ("0", "false", "no")
HOST = os.getenv("PRS_HOST", "0.0.0.0")
PORT = int(os.getenv("PRS_PORT", "8000"))
CORS_RAW = os.getenv("PRS_ALLOW_ORIGINS", "*").strip()
CORS_ORIGINS = ["*"] if CORS_RAW in ("", "*") else [o.strip() for o in CORS_RAW.split(",") if o.strip()]
SERVICE_VERSION = "1.0.0"
STEMS = ("vocals", "drums", "bass", "other")
ALLOWED_EXT = {".mp3", ".wav", ".flac", ".aac", ".m4a", ".mp4", ".ogg", ".opus", ".aiff", ".aif", ".webm"}
MODEL_SAFE = re.sub(r"[^A-Za-z0-9_.-]+", "_", MODEL)[:40]

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Optional Demucs / Torch imports
# ---------------------------------------------------------------------------
TORCH = None
DEMUCS_API = None
DEMUCS_IMPORT_ERROR = ""
try:
    import torch as _torch  # type: ignore
    import demucs.api as _demucs_api  # type: ignore

    TORCH = _torch
    DEMUCS_API = _demucs_api
except Exception as exc:  # pragma: no cover - depends on user's install
    DEMUCS_IMPORT_ERROR = f"{type(exc).__name__}: {exc}"


def _version(package: str) -> str:
    try:
        return importlib.metadata.version(package)
    except Exception:
        return ""


def _cuda_available() -> bool:
    try:
        return bool(TORCH is not None and TORCH.cuda.is_available())
    except Exception:
        return False


def _gpu_name() -> str:
    try:
        if TORCH is not None and TORCH.cuda.is_available():
            return str(TORCH.cuda.get_device_name(0))
    except Exception:
        pass
    return ""


def _gpu_memory_mb() -> Optional[int]:
    try:
        if TORCH is not None and TORCH.cuda.is_available():
            return int(TORCH.cuda.get_device_properties(0).total_memory / (1024 * 1024))
    except Exception:
        pass
    return None


def _resolve_device() -> str:
    if REQUESTED_DEVICE.lower() in ("cpu", "cuda"):
        return REQUESTED_DEVICE.lower()
    return "cuda" if _cuda_available() else "cpu"


def _ffmpeg_available() -> bool:
    return bool(shutil.which("ffmpeg"))


# ---------------------------------------------------------------------------
# Job store + queue
# ---------------------------------------------------------------------------
JOBS_LOCK = threading.RLock()
JOBS_STORE: dict[str, dict[str, Any]] = {}
JOB_QUEUE: Optional[asyncio.Queue[str]] = None
SEPARATOR: Any = None
SEPARATOR_KEY: Optional[tuple[Any, ...]] = None
SEPARATOR_LOCK = threading.Lock()


def _job_id(sha256: str) -> str:
    return f"{sha256[:20]}-{MODEL_SAFE}"


def _job_dir(job_id: str) -> Path:
    return CACHE_DIR / job_id


def _public_job(job: dict[str, Any]) -> dict[str, Any]:
    job_hash = str(job.get("hash") or "")
    return {
        "id": job["id"],
        "status": job["status"],
        "progress": round(float(job.get("progress", 0.0)), 1),
        "error": job.get("error"),
        "message": job.get("message"),
        "name": job.get("name"),
        "model": job.get("model", MODEL),
        "device": job.get("device"),
        "created_at": job.get("created_at"),
        "updated_at": job.get("updated_at"),
        "cached": bool(job.get("cached", False)),
        "size_bytes": job.get("size_bytes"),
        "hash": job_hash,
        "hash_prefix": (job_hash or str(job.get("id") or "").split("-")[0])[:20],
        "library_path": job.get("library_path") or "",
        "queue_position": job.get("queue_position"),
        "stems": {k: f"/api/jobs/{quote(job['id'])}/stems/{k}.wav" for k in STEMS} if job.get("status") == "done" else {},
    }


def _touch(job: dict[str, Any], **fields: Any) -> None:
    with JOBS_LOCK:
        job.update(fields)
        job["updated_at"] = time.time()


def _queue_depth() -> int:
    if JOB_QUEUE is None:
        return 0
    try:
        return int(JOB_QUEUE.qsize())
    except Exception:
        return 0


def _load_cached_jobs() -> None:
    """Make previously completed cache entries available after a restart."""
    if not CACHE_DIR.exists():
        return
    for meta_path in CACHE_DIR.glob("*/meta.json"):
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            job_id = meta.get("id") or meta_path.parent.name
            stem_paths = {k: meta_path.parent / f"{k}.wav" for k in STEMS}
            if not all(p.exists() and p.stat().st_size > 1024 for p in stem_paths.values()):
                continue
            job = {
                "id": job_id,
                "status": "done",
                "progress": 100.0,
                "error": None,
                "message": "Cached on this PC",
                "name": meta.get("name") or "Cached track",
                "model": meta.get("model", MODEL),
                "device": meta.get("device", "cached"),
                "created_at": meta.get("created_at", time.time()),
                "updated_at": meta.get("updated_at", time.time()),
                "cached": True,
                "size_bytes": meta.get("size_bytes"),
                "hash": meta.get("hash") or "",
                "library_path": meta.get("library_path") or "",
                "_source_path": None,
                "_job_dir": meta_path.parent,
            }
            with JOBS_LOCK:
                JOBS_STORE[job_id] = job
        except Exception:
            continue


def _get_job(job_id: str) -> Optional[dict[str, Any]]:
    with JOBS_LOCK:
        return JOBS_STORE.get(job_id)


def _enqueue_job(job_id: str) -> None:
    global JOB_QUEUE
    if JOB_QUEUE is None:
        raise RuntimeError("Server queue is not running")
    try:
        JOB_QUEUE.put_nowait(job_id)
    except Exception as exc:
        raise RuntimeError(f"Could not queue job: {exc}") from exc


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _safe_name(value: Optional[str], fallback: str = "Untitled") -> str:
    if not value:
        return fallback
    name = Path(str(value).replace("\\", "/")).name.strip()
    return (name or fallback)[:140]


# ---------------------------------------------------------------------------
# Library helpers
# ---------------------------------------------------------------------------
def _music_dir() -> Path:
    MUSIC_DIR.mkdir(parents=True, exist_ok=True)
    return MUSIC_DIR


def _resolve_library_path(relative: str) -> Path:
    root = _music_dir()
    if not relative:
        raise HTTPException(status_code=400, detail="Missing library path.")
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise HTTPException(status_code=403, detail="That path is outside the music folder.") from exc
    if not candidate.is_file():
        raise HTTPException(status_code=404, detail="Audio file not found in PRS_MUSIC_DIR.")
    return candidate


def _library_item(relative: str, path: Path) -> dict[str, Any]:
    st = path.stat()
    return {
        "name": path.stem,
        "path": relative,
        "size": st.st_size,
        "modified": st.st_mtime,
        "ext": path.suffix.lower().lstrip("."),
    }


def _list_library(limit: int = 500) -> list[dict[str, Any]]:
    root = _music_dir()
    items: list[dict[str, Any]] = []
    for path in root.rglob("*"):
        if len(items) >= limit:
            break
        try:
            if not path.is_file() or path.suffix.lower() not in ALLOWED_EXT:
                continue
            rel_parts = path.relative_to(root).parts
            if any(part.startswith(".") for part in rel_parts):
                continue
            rel = path.relative_to(root).as_posix()
            items.append(_library_item(rel, path))
        except Exception:
            continue
    items.sort(key=lambda x: (x["name"].lower(), x["path"]))
    return items


# ---------------------------------------------------------------------------
# Separation worker
# ---------------------------------------------------------------------------
def _set_queue_positions() -> None:
    if JOB_QUEUE is None:
        return
    try:
        pending = list(JOB_QUEUE._queue)  # type: ignore[attr-defined]
    except Exception:
        return
    with JOBS_LOCK:
        for i, jid in enumerate(pending):
            job = JOBS_STORE.get(jid)
            if job and job.get("status") == "queued":
                job["queue_position"] = i


def _reset_separator() -> None:
    global SEPARATOR, SEPARATOR_KEY
    with SEPARATOR_LOCK:
        SEPARATOR = None
        SEPARATOR_KEY = None
    try:
        if TORCH is not None and TORCH.cuda.is_available():
            TORCH.cuda.empty_cache()
    except Exception:
        pass


def _get_separator(device: str, segment: Optional[int]) -> Any:
    global SEPARATOR, SEPARATOR_KEY
    if DEMUCS_API is None:
        raise RuntimeError("Demucs is not installed. Run the install script for your OS.")
    key = ("pocket-remix", MODEL, str(device), segment, float(OVERLAP), int(SHIFTS))
    with SEPARATOR_LOCK:
        if SEPARATOR is not None and SEPARATOR_KEY == key:
            return SEPARATOR
        SEPARATOR = None
        SEPARATOR_KEY = None
        kwargs: dict[str, Any] = {
            "model": MODEL,
            "device": device,
            "shifts": SHIFTS,
            "overlap": OVERLAP,
            "split": True,
            "jobs": JOBS,
            "progress": False,
        }
        if segment is not None:
            kwargs["segment"] = int(segment)
        SEPARATOR = DEMUCS_API.Separator(**kwargs)
        SEPARATOR_KEY = key
        return SEPARATOR


def _run_demucs(job_id: str) -> None:
    job = _get_job(job_id)
    if not job:
        return
    source_path: Optional[Path] = job.get("_source_path")
    out_dir = _job_dir(job_id)
    if source_path is None or not source_path.exists():
        _touch(job, status="error", error="The source audio file disappeared.", progress=0.0)
        return
    try:
        if out_dir.exists():
            shutil.rmtree(out_dir, ignore_errors=True)
        out_dir.mkdir(parents=True, exist_ok=True)
    except Exception as exc:
        _touch(job, status="error", error=f"Could not prepare the cache folder: {exc}", progress=0.0)
        return

    base_device = _resolve_device()
    attempts: list[tuple[str, Optional[int]]] = [(base_device, SEGMENT)]
    if base_device == "cuda":
        # 8 GB cards (RTX 3060 Ti / RTX 2070) should fit segment 7, but protect
        # against other apps using VRAM or a larger configured segment.
        smaller = 5 if SEGMENT is None else max(4, min(int(SEGMENT), 5))
        if (base_device, smaller) not in attempts:
            attempts.append(("cuda", smaller))
        attempts.append(("cpu", None))
    last_error = ""

    for attempt_index, (device, segment) in enumerate(attempts):
        try:
            _touch(job, device=device, progress=max(1.0, float(job.get("progress") or 0.0)))
            separator = _get_separator(device, segment)

            def callback(data: dict[str, Any], _job: dict[str, Any] = job) -> None:
                try:
                    state = data.get("state")
                    offset = float(data.get("segment_offset") or 0.0)
                    total = max(1.0, float(data.get("audio_length") or 1.0))
                    models = max(1, int(data.get("models") or 1))
                    model_idx = int(data.get("model_idx_in_bag") or 0)
                    shift_idx = int(data.get("shift_idx") or 0)
                    shifts = max(1, int(SHIFTS or 1))
                    frac = max(0.0, min(1.0, offset / total))
                    if state == "end":
                        frac = min(1.0, frac + 0.002)
                    stages = max(1, models * shifts)
                    stage = max(0, min(stages - 1, model_idx * shifts + shift_idx))
                    pct = 2.0 + 96.0 * ((stage + frac) / stages)
                    pct = max(2.0, min(98.0, pct))
                    _touch(_job, progress=round(pct, 1), message="Demucs is separating stems")
                except Exception:
                    pass

            try:
                separator.update_parameter(
                    callback=callback,
                    callback_arg={},
                    device=device,
                    segment=segment,
                    shifts=SHIFTS,
                    overlap=OVERLAP,
                    split=True,
                    jobs=JOBS,
                    progress=False,
                )
            except Exception:
                # Older Demucs signatures may not accept every kwarg; separate anyway.
                pass

            _touch(job, progress=2.0, message="Loading model and reading audio")
            _origin, separated = separator.separate_audio_file(source_path)
            if not isinstance(separated, dict):
                raise RuntimeError("Demucs returned no separated sources.")

            for key in STEMS:
                source = separated.get(key)
                if source is None:
                    raise RuntimeError(f"Demucs did not return the {key} stem.")
                dest = out_dir / f"{key}.wav"
                DEMUCS_API.save_audio(
                    source, str(dest), samplerate=separator.samplerate, bits_per_sample=16
                )
                if not dest.exists() or dest.stat().st_size < 512:
                    raise RuntimeError(f"The {key} stem was not written correctly.")

            meta = {
                "id": job_id, "name": job.get("name"), "model": MODEL, "device": device,
                "created_at": job.get("created_at", time.time()), "updated_at": time.time(),
                "size_bytes": job.get("size_bytes"), "fallback_attempt": attempt_index,
                "hash": job.get("hash") or "", "library_path": job.get("library_path") or "",
            }
            try:
                (out_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
            except Exception:
                pass
            _touch(job, status="done", progress=100.0, error=None, device=device, cached=True, message="Stems are ready", _source_path=None)
            return
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {exc}"
            message_lower = last_error.lower()
            oom = "out of memory" in message_lower or "cuda" in message_lower and "alloc" in message_lower
            if device == "cuda" and "out of memory" in message_lower:
                _touch(job, message="GPU memory was tight; trying a smaller segment…")
                _reset_separator()
                continue
            if device == "cuda" and attempt_index < len(attempts) - 1:
                _touch(job, message="GPU separation failed; trying CPU…")
                _reset_separator()
                continue
            break

    _touch(job, status="error", error=last_error or "Demucs separation failed.", progress=0.0, message="Separation failed")


async def _worker_loop() -> None:
    assert JOB_QUEUE is not None
    while True:
        job_id = await JOB_QUEUE.get()
        job = _get_job(job_id)
        try:
            if job is None:
                continue
            _touch(job, status="processing", progress=1.0, error=None, message="Starting Demucs", queue_position=None)
            _set_queue_positions()
            await asyncio.to_thread(_run_demucs, job_id)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            if job:
                _touch(job, status="error", error=f"{type(exc).__name__}: {exc}", message="Separation failed")
        finally:
            JOB_QUEUE.task_done()
            _set_queue_positions()


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------
@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    global JOB_QUEUE
    _load_cached_jobs()
    JOB_QUEUE = asyncio.Queue()
    task = asyncio.create_task(_worker_loop(), name="prs-demucs-worker")
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(Exception, asyncio.CancelledError):
            await task


app = FastAPI(title="Pocket Remix Studio local server", version=SERVICE_VERSION, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "Content-Length", "Content-Type"],
)
app.include_router(live_router)


class LibraryRequest(BaseModel):
    path: str


@app.get("/api/health")
async def health() -> dict[str, Any]:
    with JOBS_LOCK:
        total = len(JOBS_STORE)
        active = sum(1 for j in JOBS_STORE.values() if j.get("status") in ("queued", "processing"))
        errors = sum(1 for j in JOBS_STORE.values() if j.get("status") == "error")
    available = DEMUCS_API is not None and TORCH is not None
    err = "" if available else (DEMUCS_IMPORT_ERROR or "Demucs/Torch import failed")
    return {
        "status": "ok",
        "service": "pocket-remix-server",
        "version": SERVICE_VERSION,
        "model": MODEL,
        "requested_device": REQUESTED_DEVICE,
        "device": _resolve_device() if available else "n/a",
        "cuda": _cuda_available(),
        "gpu_name": _gpu_name(),
        "gpu_memory_mb": _gpu_memory_mb(),
        "torch": _version("torch") if TORCH is not None else "",
        "demucs": _version("demucs") if DEMUCS_API is not None else "",
        "demucs_available": available,
        "error": err,
        "ffmpeg": _ffmpeg_available(),
        "queue": _queue_depth(),
        "jobs_total": total,
        "jobs_active": active,
        "jobs_error": errors,
        "segment": SEGMENT,
        "overlap": OVERLAP,
        "shifts": SHIFTS,
        "max_upload_mb": MAX_UPLOAD_MB,
        "music_dir": str(_music_dir()),
        "cache_dir": str(CACHE_DIR),
    }


def _serve_job_if_available(job_id: str) -> Optional[JSONResponse]:
    existing = _get_job(job_id)
    if existing is None:
        return None
    if existing.get("status") == "done":
        # Verify files are still present.
        out_dir = _job_dir(job_id)
        if all((out_dir / f"{k}.wav").exists() for k in STEMS):
            return JSONResponse(_public_job(existing), status_code=200)
        # Missing output: let the caller rebuild it.
        with JOBS_LOCK:
            JOBS_STORE.pop(job_id, None)
        return None
    if existing.get("status") in ("queued", "processing"):
        return JSONResponse(_public_job(existing), status_code=202)
    # Failed job: remove the old entry so a retry can create a new one.
    with JOBS_LOCK:
        JOBS_STORE.pop(job_id, None)
    return None


def _start_job(job_id: str, *, source_path: Path, name: str, size_bytes: int, hash: str = "", library_path: Optional[str] = None) -> JSONResponse:
    incoming = _get_job(job_id)
    if incoming is not None:
        if incoming.get("status") == "done":
            out_dir = _job_dir(job_id)
            if all((out_dir / f"{k}.wav").exists() for k in STEMS):
                return JSONResponse(_public_job(incoming), status_code=200)
            with JOBS_LOCK:
                JOBS_STORE.pop(job_id, None)
        elif incoming.get("status") in ("queued", "processing"):
            return JSONResponse(_public_job(incoming), status_code=202)
        else:
            with JOBS_LOCK:
                JOBS_STORE.pop(job_id, None)
    now = time.time()
    job = {
        "id": job_id, "status": "queued", "progress": 0.0, "error": None,
        "message": "Waiting for the local GPU queue", "name": name, "model": MODEL,
        "device": _resolve_device(), "created_at": now, "updated_at": now,
        "cached": False, "size_bytes": size_bytes, "queue_position": None,
        "hash": hash,
        "_source_path": source_path, "_job_dir": _job_dir(job_id),
        "library_path": library_path,
    }
    with JOBS_LOCK:
        JOBS_STORE[job_id] = job
    _enqueue_job(job_id)
    _set_queue_positions()
    return JSONResponse(_public_job(job), status_code=202)


def _safe_cache_id(job_id: str) -> Optional[str]:
    value = str(job_id or "").strip()
    if not value or len(value) > 120:
        return None
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", value):
        return None
    if ".." in value:
        return None
    try:
        (CACHE_DIR / value).resolve().relative_to(CACHE_DIR.resolve())
    except Exception:
        return None
    return value


def _dir_size_bytes(path: Path) -> int:
    total = 0
    try:
        for item in path.rglob("*"):
            try:
                if item.is_file():
                    total += item.stat().st_size
            except Exception:
                continue
    except Exception:
        return 0
    return int(total)


def _stem_sizes(out_dir: Path) -> dict[str, int]:
    sizes: dict[str, int] = {}
    for key in STEMS:
        try:
            path = out_dir / f"{key}.wav"
            sizes[key] = path.stat().st_size if path.is_file() else 0
        except Exception:
            sizes[key] = 0
    return sizes


def _cache_entry_for_job(job: dict[str, Any]) -> Optional[dict[str, Any]]:
    if not job or job.get("status") != "done":
        return None
    job_id = str(job.get("id") or "")
    if not job_id:
        return None
    out_dir = _job_dir(job_id)
    stem_bytes = _stem_sizes(out_dir)
    if not stem_bytes or any(value <= 0 for value in stem_bytes.values()):
        return None
    job_hash = str(job.get("hash") or "")
    prefix = (job_hash or job_id.split("-")[0])[:20]
    return {
        "id": job_id,
        "name": job.get("name") or "Cached track",
        "model": job.get("model", MODEL),
        "device": job.get("device") or "cached",
        "hash": job_hash,
        "hash_prefix": prefix,
        "created_at": job.get("created_at"),
        "updated_at": job.get("updated_at"),
        "source_size_bytes": job.get("size_bytes"),
        "cache_bytes": _dir_size_bytes(out_dir),
        "stem_bytes": stem_bytes,
        "library_path": job.get("library_path") or "",
    }


def _list_cache_entries() -> list[dict[str, Any]]:
    with JOBS_LOCK:
        jobs = list(JOBS_STORE.values())
    entries: list[dict[str, Any]] = []
    for job in jobs:
        entry = _cache_entry_for_job(job)
        if entry is not None:
            entries.append(entry)
    entries.sort(key=lambda item: (str(item.get("name") or "").lower(), str(item.get("id") or "")))
    return entries


def _remove_cache_dir(path: Path) -> int:
    freed = _dir_size_bytes(path)
    shutil.rmtree(path, ignore_errors=True)
    return int(freed)


@app.post("/api/separate")
async def separate_upload(file: UploadFile = File(...), name: Optional[str] = Form(None)) -> JSONResponse:
    if DEMUCS_API is None or TORCH is None:
        raise HTTPException(status_code=503, detail=f"Demucs is not available on the server: {DEMUCS_IMPORT_ERROR or 'install it with the install script'}")
    original = _safe_name(name or file.filename)
    ext = Path(original).suffix.lower()
    if ext not in ALLOWED_EXT:
        # Some iPhone files arrive without an extension. Keep a neutral fallback;
        # FFmpeg/TorchAudio will probe the actual format.
        ext = ".audio"
    token = uuid.uuid4().hex
    tmp_path = UPLOAD_DIR / f".incoming-{token}{ext}"
    total = 0
    h = hashlib.sha256()
    try:
        with tmp_path.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail=f"File is larger than the {MAX_UPLOAD_MB} MB limit (PRS_MAX_UPLOAD_MB).")
                h.update(chunk)
                out.write(chunk)
    except HTTPException:
        with contextlib.suppress(Exception):
            tmp_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        with contextlib.suppress(Exception):
            tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Could not receive the upload: {exc}") from exc
    finally:
        with contextlib.suppress(Exception):
            await file.close()
    if total <= 0:
        with contextlib.suppress(Exception):
            tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="The uploaded file was empty.")
    sha = h.hexdigest()
    job_id = _job_id(sha)
    existing = _serve_job_if_available(job_id)
    if existing is not None:
        with contextlib.suppress(Exception):
            tmp_path.unlink(missing_ok=True)
        return existing
    final_path = UPLOAD_DIR / f"{sha[:24]}{ext}"
    try:
        if final_path.exists() and final_path.stat().st_size == total:
            tmp_path.unlink(missing_ok=True)
        else:
            os.replace(tmp_path, final_path)
    except Exception as exc:
        with contextlib.suppress(Exception):
            tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Could not store the upload: {exc}") from exc
    return _start_job(job_id, source_path=final_path, name=original, size_bytes=total, hash=sha, library_path=None)


@app.post("/api/separate-library")
async def separate_library(payload: LibraryRequest) -> JSONResponse:
    if DEMUCS_API is None or TORCH is None:
        raise HTTPException(status_code=503, detail=f"Demucs is not available on the server: {DEMUCS_IMPORT_ERROR or 'install it with the install script'}")
    path = _resolve_library_path(payload.path)
    ext = path.suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(status_code=415, detail="That file type is not supported for separation.")
    try:
        sha = _sha256_file(path)
        size = path.stat().st_size
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not read that library file: {exc}") from exc
    job_id = _job_id(sha)
    existing = _serve_job_if_available(job_id)
    if existing is not None:
        return existing
    return _start_job(job_id, source_path=path, name=path.stem, size_bytes=size, hash=sha, library_path=payload.path)


@app.get("/api/jobs/{job_id}")
async def job_status(job_id: str) -> JSONResponse:
    job = _get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found. It may have been cleared from the PC cache.")
    return JSONResponse(_public_job(job))


@app.get("/api/jobs/{job_id}/stems/{stem}.wav")
async def job_stem(job_id: str, stem: str) -> FileResponse:
    if stem not in STEMS:
        raise HTTPException(status_code=404, detail="Unknown stem.")
    job = _get_job(job_id)
    if job is None:
        # It may be a cached job that was not loaded yet.
        _load_cached_jobs()
        job = _get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job.get("status") != "done":
        raise HTTPException(status_code=409, detail="Stems are not ready yet.")
    path = _job_dir(job_id) / f"{stem}.wav"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stem file is missing from the cache. Run the job again.")
    return FileResponse(path, media_type="audio/wav", filename=f"{job.get('name') or 'track'}-{stem}.wav")


@app.get("/api/cache")
async def cache_list() -> dict[str, Any]:
    entries = _list_cache_entries()
    return {
        "cache_dir": str(CACHE_DIR),
        "count": len(entries),
        "total_bytes": sum(int(item.get("cache_bytes") or 0) for item in entries),
        "items": entries,
    }


@app.delete("/api/cache")
async def cache_clear() -> dict[str, Any]:
    with JOBS_LOCK:
        active_dirs = {
            str(Path(job.get("_job_dir") or _job_dir(job_id)).resolve())
            for job_id, job in JOBS_STORE.items()
            if job.get("status") in ("queued", "processing")
        }
        removable_ids = [
            job_id for job_id, job in JOBS_STORE.items()
            if job.get("status") not in ("queued", "processing")
        ]
    removed = 0
    freed = 0
    if CACHE_DIR.exists():
        for child in sorted(CACHE_DIR.iterdir()):
            try:
                if not child.is_dir() or str(child.resolve()) in active_dirs:
                    continue
                freed += await asyncio.to_thread(_remove_cache_dir, child)
                removed += 1
            except Exception:
                continue
    with JOBS_LOCK:
        for job_id in removable_ids:
            job = JOBS_STORE.get(job_id)
            if job and job.get("status") not in ("queued", "processing"):
                JOBS_STORE.pop(job_id, None)
    return {"ok": True, "removed": removed, "freed_bytes": int(freed)}


@app.delete("/api/cache/{job_id}")
async def cache_delete(job_id: str) -> dict[str, Any]:
    clean = _safe_cache_id(job_id)
    if clean is None:
        raise HTTPException(status_code=400, detail="Invalid cache entry id.")
    job = _get_job(clean)
    if job is None:
        _load_cached_jobs()
        job = _get_job(clean)
    if job is None:
        raise HTTPException(status_code=404, detail="Cache entry not found.")
    if job.get("status") in ("queued", "processing"):
        raise HTTPException(status_code=409, detail="A separation for this song is still running; wait for it to finish before deleting its cache.")
    out_dir = _job_dir(clean)
    freed = 0
    if out_dir.exists():
        freed = await asyncio.to_thread(_remove_cache_dir, out_dir)
    with JOBS_LOCK:
        JOBS_STORE.pop(clean, None)
    return {"ok": True, "id": clean, "freed_bytes": freed}


@app.get("/api/library")
async def library() -> dict[str, Any]:
    try:
        items = _list_library()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not list the music library: {exc}") from exc
    return {"root": str(_music_dir()), "count": len(items), "items": items}


@app.get("/api/library/track")
async def library_track(path: str = Query(..., description="Relative path inside PRS_MUSIC_DIR")) -> FileResponse:
    file_path = _resolve_library_path(path)
    media_type = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
    return FileResponse(file_path, media_type=media_type, filename=file_path.name, headers={"Accept-Ranges": "bytes"})


# Serve the PWA from the same HTTPS/HTTP endpoint when the project files sit beside server/.
if SERVE_PWA and (PROJECT_DIR / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(PROJECT_DIR), html=True), name="pwa")


if __name__ == "__main__":
    import uvicorn

    print("Pocket Remix Studio local server")
    print(f"  Model: {MODEL} · requested device: {REQUESTED_DEVICE}")
    if DEMUCS_API is None:
        print(f"  Demucs unavailable: {DEMUCS_IMPORT_ERROR}")
    else:
        print(f"  CUDA available: {_cuda_available()} · GPU: {_gpu_name() or 'n/a'}")
    print(f"  Music library: {_music_dir()}")
    print(f"  Cache: {CACHE_DIR}")
    print(f"  Open on this PC: http://127.0.0.1:{PORT}")
    print("  On iPhone use an HTTPS route (Tailscale/Cloudflare Tunnel) or serve this endpoint itself over trusted HTTPS.")
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
