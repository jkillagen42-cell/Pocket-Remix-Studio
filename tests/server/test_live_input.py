"""Live input prototype checks that run without PyTorch, Demucs or audio devices."""
from __future__ import annotations

import asyncio
import importlib.util
import struct
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
LIVE = ROOT / "server" / "live_input.py"


def _load():
    spec = importlib.util.spec_from_file_location("prs_live_input_under_test", LIVE)
    module = importlib.util.module_from_spec(spec)
    sys.modules["prs_live_input_under_test"] = module
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


live = _load()


class FakeSocket:
    def __init__(self):
        self.accepted = False
        self.jsons = []
        self.blocks = []
        self.closed = False

    async def accept(self):
        self.accepted = True

    async def send_json(self, payload):
        self.jsons.append(payload)

    async def send_bytes(self, payload):
        self.blocks.append(bytes(payload))

    async def close(self):
        self.closed = True


def test_capabilities_and_plan_are_local_and_bounded():
    caps = live.live_capabilities()
    assert {"pyaudiowpatch", "sounddevice", "pactl", "parec"} <= set(caps["backends"])
    assert isinstance(caps["notes"], list) and caps["notes"]
    plan = live.stream_plan(7.8, 0.25)
    assert plan["segmentSeconds"] == 7.8
    assert plan["hopSeconds"] == 5.85
    assert plan["realtimeRtfBelow"] == 0.75
    assert live.stream_plan(99, 0.25)["segmentSeconds"] == 7.8
    assert live.stream_plan(7.8, 0.0)["realtimeRtfBelow"] == 1.0


def test_tone_block_is_stereo_16bit_pcm_and_deterministic():
    block = live.tone_block(0, 480, 48000)
    assert len(block) == 480 * 4
    assert block == live.tone_block(0, 480, 48000)
    left0, right0 = struct.unpack_from("<hh", block, 0)
    assert left0 == 0 and right0 == 0
    assert max(abs(v) for v in struct.unpack(f"<{480 * 2}h", block)) <= 32767
    assert live.tone_block(480, 480, 48000) != block


def test_sources_always_include_the_test_tone():
    sources = live.list_live_sources()
    assert sources[0]["id"] == "tone"
    assert sources[0]["kind"] == "test_tone"
    assert sources[0]["available"] is True


def test_websocket_stream_sends_hello_and_test_tone_blocks():
    app = FastAPI()
    app.include_router(live.live_router)
    with TestClient(app) as client:
        res = client.get("/api/live/sources")
        assert res.status_code == 200
        body = res.json()
        assert body["sample_rate"] == 48000
        assert body["channels"] == 2
        assert body["block_frames"] == 4800
        assert body["stream_path"] == "/ws/live"
        with client.websocket_connect("/ws/live?source=tone&blocks=2") as websocket:
            hello = websocket.receive_json()
            assert hello["type"] == "hello"
            assert hello["sampleRate"] == 48000
            assert hello["channels"] == 2
            assert hello["blockFrames"] == 4800
            first = websocket.receive_bytes()
            second = websocket.receive_bytes()
            assert len(first) == 4800 * 4
            assert len(second) == 4800 * 4
            assert first != second


def test_fake_websocket_pacing_and_unknown_source_errors():
    async def run():
        fake = FakeSocket()
        await live.stream_live(fake, "tone", blocks=2, pace=False)
        return fake

    fake = asyncio.run(run())
    assert fake.accepted is True
    assert len(fake.jsons) == 1 and fake.jsons[0]["type"] == "hello"
    assert len(fake.blocks) == 2 and all(len(b) == 4800 * 4 for b in fake.blocks)

    async def bad():
        fake2 = FakeSocket()
        await live.stream_live(fake2, "nope", blocks=1, pace=False)
        return fake2

    fake2 = asyncio.run(bad())
    assert any(message.get("type") == "error" for message in fake2.jsons)
