"""Server API checks that run without PyTorch/Demucs installed.

These cover health, library listing/streaming, path-traversal protection, CORS
and the Demucs-unavailable error path. Demucs itself is not required.
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
SERVER_MAIN = ROOT / "server" / "main.py"


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    base = tmp_path_factory.mktemp("prs-server")
    music = base / "music"
    (music / "sub").mkdir(parents=True)
    (music / "song.mp3").write_bytes(b"ID3fake-mp3-data")
    (music / "sub" / "track.wav").write_bytes(b"RIFFfake-wav-data")
    (music / "notes.txt").write_text("not audio", encoding="utf-8")
    (base / "outside.mp3").write_bytes(b"secret outside")

    data = base / "data"
    os.environ["PRS_DATA_DIR"] = str(data)
    os.environ["PRS_MUSIC_DIR"] = str(music)
    os.environ["PRS_SERVE_PWA"] = "0"
    os.environ["PRS_HOST"] = "127.0.0.1"

    spec = importlib.util.spec_from_file_location("prs_server_under_test", SERVER_MAIN)
    module = importlib.util.module_from_spec(spec)
    sys.modules["prs_server_under_test"] = module
    assert spec.loader is not None
    spec.loader.exec_module(module)

    # Seed completed cache entries before the app starts so its lifespan loads them.
    cache_dir = module.CACHE_DIR
    cache_dir.mkdir(parents=True, exist_ok=True)
    stem_size = 2048
    stem_payload = b"RIFF" + bytes([stem_size % 251]) * stem_size

    def _seed_cache(job_id: str, name: str, full_hash: str, *, with_hash: bool = True) -> Path:
        out = cache_dir / job_id
        out.mkdir(parents=True, exist_ok=True)
        for key in ("vocals", "drums", "bass", "other"):
            (out / f"{key}.wav").write_bytes(stem_payload)
        meta = {
            "id": job_id,
            "name": name,
            "model": "htdemucs",
            "device": "cuda",
            "created_at": 1700000000.0,
            "updated_at": 1700000100.0,
            "size_bytes": 4096,
            "library_path": f"{name}.mp3",
        }
        if with_hash:
            meta["hash"] = full_hash
        (out / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
        return out

    full_hash = "a" * 64
    current_id = "a" * 20 + "-htdemucs"
    cache_current = _seed_cache(current_id, "Cached Song", full_hash)
    # Legacy entry: meta.json has no hash, so the job-id prefix stands in for it.
    legacy_id = "b" * 20 + "-htdemucs"
    cache_legacy = _seed_cache(legacy_id, "Legacy Song", "", with_hash=False)

    with TestClient(module.app) as client:
        yield {
            "client": client,
            "module": module,
            "music": music,
            "base": base,
            "cache_dir": cache_dir,
            "cache_current": cache_current,
            "cache_legacy": cache_legacy,
            "current_id": current_id,
            "legacy_id": legacy_id,
            "full_hash": full_hash,
            "stem_payload": stem_payload,
        }


def test_health_reports_service_and_demucs_status(server):
    res = server["client"].get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "pocket-remix-server"
    assert body["model"]
    assert "demucs_available" in body
    assert isinstance(body["queue"], int)
    assert body["music_dir"] == str(server["music"].resolve())
    if not body["demucs_available"]:
        assert body["error"]


def test_library_lists_audio_only_and_streams_track(server):
    client = server["client"]
    res = client.get("/api/library")
    assert res.status_code == 200
    body = res.json()
    names = sorted(item["name"] for item in body["items"])
    assert "song" in names
    assert "track" in names
    assert "notes" not in names
    assert body["count"] == len(body["items"]) == 2
    assert body["root"] == str(server["music"].resolve())

    track = client.get("/api/library/track", params={"path": "song.mp3"})
    assert track.status_code == 200
    assert track.content == b"ID3fake-mp3-data"
    assert track.headers.get("accept-ranges") == "bytes"
    assert "audio" in track.headers.get("content-type", "")

    nested = client.get("/api/library/track", params={"path": "sub/track.wav"})
    assert nested.status_code == 200
    assert nested.content == b"RIFFfake-wav-data"


def test_library_rejects_traversal_missing_and_empty_paths(server):
    client = server["client"]
    escaped = client.get("/api/library/track", params={"path": "../outside.mp3"})
    assert escaped.status_code == 403
    absolute = client.get("/api/library/track", params={"path": "/etc/passwd"})
    assert absolute.status_code in (403, 404)
    missing = client.get("/api/library/track", params={"path": "does-not-exist.mp3"})
    assert missing.status_code == 404
    empty = client.get("/api/library/track", params={"path": ""})
    assert empty.status_code == 400
    not_audio = client.get("/api/library/track", params={"path": "notes.txt"})
    assert not_audio.status_code == 200


def test_missing_jobs_return_404(server):
    client = server["client"]
    assert client.get("/api/jobs/nope").status_code == 404
    assert client.get("/api/jobs/nope/stems/vocals.wav").status_code == 404
    assert client.get("/api/jobs/nope/stems/drums.wav").status_code == 404
    # Unknown stem name on an unknown job is still a clean JSON error.
    res = client.get("/api/jobs/nope/stems/banana.wav")
    assert res.status_code == 404


def test_cors_allows_origin(server):
    res = server["client"].get("/api/health", headers={"Origin": "https://pocket-remix.example"})
    assert res.status_code == 200
    assert res.headers.get("access-control-allow-origin") in ("*", "https://pocket-remix.example")


def test_separation_error_paths_when_demucs_missing_or_available(server):
    client = server["client"]
    health = client.get("/api/health").json()
    if not health["demucs_available"]:
        upload = client.post(
            "/api/separate",
            files={"file": ("song.mp3", b"ID3fake-mp3-data", "audio/mpeg")},
            data={"name": "song.mp3"},
        )
        assert upload.status_code == 503
        assert "Demucs" in upload.json()["detail"] or "demucs" in upload.json()["detail"].lower()

        library = client.post("/api/separate-library", json={"path": "song.mp3"})
        assert library.status_code == 503
    else:  # pragma: no cover - depends on optional CUDA/PyTorch environment
        library = client.post("/api/separate-library", json={"path": "../outside.mp3"})
        assert library.status_code == 403
        upload = client.post(
            "/api/separate",
            files={"file": ("song.mp3", b"ID3fake-mp3-data", "audio/mpeg")},
            data={"name": "song.mp3"},
        )
        assert upload.status_code in (202, 200)


def test_cache_list_reports_hashes_and_sizes(server):
    client = server["client"]
    res = client.get("/api/cache")
    assert res.status_code == 200
    body = res.json()
    assert body["cache_dir"] == str(server["cache_dir"].resolve())
    items = body["items"]
    assert body["count"] == len(items)
    assert body["total_bytes"] == sum(item["cache_bytes"] for item in items)
    by_id = {item["id"]: item for item in items}

    current = by_id[server["current_id"]]
    assert current["name"] == "Cached Song"
    assert current["hash"] == server["full_hash"]
    assert current["hash_prefix"] == "a" * 20
    assert current["source_size_bytes"] == 4096
    assert current["library_path"] == "Cached Song.mp3"
    expected_stem = len(server["stem_payload"])
    assert current["stem_bytes"] == {key: expected_stem for key in ("vocals", "drums", "bass", "other")}
    meta_size = (server["cache_current"] / "meta.json").stat().st_size
    assert current["cache_bytes"] == 4 * expected_stem + meta_size
    assert current["cache_bytes"] == sum(p.stat().st_size for p in server["cache_current"].rglob("*") if p.is_file())

    # Legacy cache entries without a stored hash fall back to the job-id prefix.
    legacy = by_id[server["legacy_id"]]
    assert legacy["name"] == "Legacy Song"
    assert legacy["hash"] == ""
    assert legacy["hash_prefix"] == "b" * 20
    assert legacy["cache_bytes"] == 4 * expected_stem + (server["cache_legacy"] / "meta.json").stat().st_size

    # Job responses expose the same hash hints, and cached stems stay servable.
    job = client.get(f"/api/jobs/{server['current_id']}")
    assert job.status_code == 200
    job_body = job.json()
    assert job_body["hash"] == server["full_hash"]
    assert job_body["hash_prefix"] == "a" * 20
    assert job_body["library_path"] == "Cached Song.mp3"
    legacy_job = client.get(f"/api/jobs/{server['legacy_id']}").json()
    assert legacy_job["hash"] == ""
    assert legacy_job["hash_prefix"] == "b" * 20

    stem = client.get(f"/api/jobs/{server['current_id']}/stems/vocals.wav")
    assert stem.status_code == 200
    assert stem.content == server["stem_payload"]


def test_cache_delete_removes_single_entry(server):
    client = server["client"]
    assert client.delete("/api/cache/bad%24id").status_code == 400
    assert client.delete("/api/cache/does-not-exist").status_code == 404

    target_id = server["current_id"]
    expected_bytes = sum(p.stat().st_size for p in server["cache_current"].rglob("*") if p.is_file())
    res = client.delete(f"/api/cache/{target_id}")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["id"] == target_id
    assert body["freed_bytes"] == expected_bytes
    assert not server["cache_current"].exists()
    assert client.get(f"/api/jobs/{target_id}").status_code == 404
    assert client.delete(f"/api/cache/{target_id}").status_code == 404

    listed = client.get("/api/cache").json()
    ids = [item["id"] for item in listed["items"]]
    assert target_id not in ids
    assert server["legacy_id"] in ids


def test_cache_clear_removes_cached_dirs_and_jobs(server):
    client = server["client"]
    legacy_dir = server["cache_legacy"]
    expected_bytes = sum(p.stat().st_size for p in legacy_dir.rglob("*") if p.is_file())
    res = client.delete("/api/cache")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["removed"] >= 1
    assert body["freed_bytes"] >= expected_bytes
    assert not legacy_dir.exists()
    assert client.get(f"/api/jobs/{server['legacy_id']}").status_code == 404
    listed = client.get("/api/cache").json()
    assert listed["items"] == []
    assert listed["count"] == 0
    assert listed["total_bytes"] == 0
