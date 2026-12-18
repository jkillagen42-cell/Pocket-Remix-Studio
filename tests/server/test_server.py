"""Server API checks that run without PyTorch/Demucs installed.

These cover health, library listing/streaming, path-traversal protection, CORS
and the Demucs-unavailable error path. Demucs itself is not required.
"""
from __future__ import annotations

import importlib.util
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

    with TestClient(module.app) as client:
        yield {"client": client, "module": module, "music": music, "base": base}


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
