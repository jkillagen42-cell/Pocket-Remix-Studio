import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePcm16, liveCapabilityNotes, liveCapabilities, liveSchedulePoint,
  parseLiveHello, wsUrlForServer
} from '../../js/live-input.js';

test('live capabilities reflect the iPhone user agent and secure context', () => {
  const env = {
    location: { protocol: 'https:', hostname: 'jkillagen42-cell.github.io' },
    isSecureContext: true,
    AudioWorkletNode: function () {},
    WebSocket: function () {},
    navigator: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)',
      standalone: true,
      mediaDevices: { getUserMedia() {}, enumerateDevices() {} }
    }
  };
  const caps = liveCapabilities(env);
  assert.equal(caps.getUserMedia, true);
  assert.equal(caps.enumerateDevices, true);
  assert.equal(caps.pageHttps, true);
  assert.equal(caps.secureContext, true);
  assert.equal(caps.iosStandalone, true);
  assert.ok(caps.notes.some((n) => /iOS 14\.5/.test(n)));
  assert.ok(caps.notes.some((n) => /not other apps/.test(n)));
  const bare = liveCapabilities({ location: { protocol: 'http:', hostname: 'example.com' }, navigator: {} });
  assert.equal(bare.getUserMedia, false);
  assert.equal(bare.secureContext, false);
  assert.ok(liveCapabilityNotes({ navigator: {} }).some((n) => /no getUserMedia/.test(n)));
});

test('decodePcm16 converts interleaved little-endian PCM into float channels', () => {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setInt16(0, 32767, true); view.setInt16(2, -32768, true);
  view.setInt16(4, 16384, true); view.setInt16(6, -16384, true);
  const stereo = decodePcm16(buffer, 2);
  assert.equal(stereo.frames, 2);
  assert.deepEqual(Array.from(stereo.channels[0]), [32767 / 32768, 16384 / 32768]);
  assert.deepEqual(Array.from(stereo.channels[1]), [-1, -0.5]);
  const mono = decodePcm16(new Uint8Array(buffer, 0, 4), 1);
  assert.equal(mono.frames, 2);
  assert.deepEqual(Array.from(mono.channels[0]), [32767 / 32768, -1]);
  assert.equal(decodePcm16(new ArrayBuffer(0), 2).frames, 0);
});

test('parseLiveHello validates the PC stream hello', () => {
  const hello = parseLiveHello(JSON.stringify({
    type: 'hello', sampleRate: 48000, channels: 2, blockFrames: 4800, format: 's16le', source: 'tone'
  }));
  assert.deepEqual(hello, { sampleRate: 48000, channels: 2, blockFrames: 4800, format: 's16le', source: 'tone' });
  assert.throws(() => parseLiveHello('not json'), /JSON live hello/);
  assert.throws(() => parseLiveHello('{"type":"bye"}'), /not a live hello/);
  assert.throws(() => parseLiveHello('{"type":"hello","sampleRate":1,"channels":2,"blockFrames":4800}'), /sample rate/);
  assert.throws(() => parseLiveHello('{"type":"hello","sampleRate":48000,"channels":3,"blockFrames":4800}'), /mono or stereo/);
  assert.throws(() => parseLiveHello('{"type":"hello","sampleRate":48000,"channels":2,"blockFrames":4}'), /block size/);
});

test('liveSchedulePoint buffers ahead and drops stale blocks instead of adding delay', () => {
  const first = liveSchedulePoint(10, 0, { duration: 0.1, lead: 0.12, maxLead: 0.6 });
  assert.equal(first.startAt, 10.12);
  assert.equal(first.dropped, true);
  assert.equal(first.underrun, false);
  const gapless = liveSchedulePoint(10, 10.3, { duration: 0.1, lead: 0.12, maxLead: 0.6 });
  assert.equal(gapless.startAt, 10.3);
  assert.equal(gapless.dropped, false);
  assert.equal(gapless.underrun, false);
  const underrun = liveSchedulePoint(10, 10.05, { duration: 0.1, lead: 0.12, maxLead: 0.6 });
  assert.equal(underrun.startAt, 10.12);
  assert.equal(underrun.dropped, false);
  assert.equal(underrun.underrun, true);
  const backlog = liveSchedulePoint(10, 11.2, { duration: 0.1, lead: 0.12, maxLead: 0.6 });
  assert.equal(backlog.startAt, 10.12);
  assert.equal(backlog.dropped, true);
  assert.equal(backlog.underrun, false);
});

test('wsUrlForServer maps servers to wss and explains HTTPS mixed content', () => {
  assert.equal(wsUrlForServer('https://pocket-remix.example.ts.net'), 'wss://pocket-remix.example.ts.net/ws/live');
  assert.equal(wsUrlForServer('http://192.168.1.20:8000', { pageHttps: false }), 'ws://192.168.1.20:8000/ws/live');
  assert.equal(wsUrlForServer('http://localhost:8000', { pageHttps: true }), 'ws://localhost:8000/ws/live');
  assert.throws(() => wsUrlForServer('http://192.168.1.20:8000', { pageHttps: true }), /mixed content/);
  assert.throws(() => wsUrlForServer('', {}), /server URL/);
  assert.throws(() => wsUrlForServer('ftp://example.com'), /https:\/\/ or http:\/\//);
});
