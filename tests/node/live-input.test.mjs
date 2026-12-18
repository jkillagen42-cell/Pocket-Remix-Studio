import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePcm16, fetchLiveSources, httpUrlForServer, liveCapabilityNotes, liveCapabilities,
  liveSchedulePoint, liveStreamUrl, parseLiveHello, wsUrlForServer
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

test('parseLiveHello validates mix and four-stem hellos', () => {
  const mix = parseLiveHello(JSON.stringify({
    type: 'hello', sampleRate: 48000, channels: 2, blockFrames: 4800, format: 's16le', source: 'tone'
  }));
  assert.deepEqual(mix, {
    mode: 'mix', stems: [], sampleRate: 48000, channels: 2, totalChannels: 2, blockFrames: 4800,
    error: '', format: 's16le', source: 'tone'
  });
  const stems = parseLiveHello(JSON.stringify({
    type: 'hello', mode: 'stems', stems: ['vocals', 'drums', 'bass', 'other'], stemChannels: 2,
    totalChannels: 8, sampleRate: 48000, blockFrames: 4800, source: 'tone'
  }));
  assert.equal(stems.mode, 'stems');
  assert.equal(stems.totalChannels, 8);
  assert.deepEqual(stems.stems, ['vocals', 'drums', 'bass', 'other']);
  assert.equal(stems.error, '');
  const failed = parseLiveHello('{"type":"hello","mode":"stems","stems":["vocals","drums","bass","other"],"stemChannels":2,"totalChannels":8,"sampleRate":48000,"blockFrames":4800,"error":"Demucs needed"}');
  assert.equal(failed.error, 'Demucs needed');
  assert.throws(() => parseLiveHello('not json'), /JSON live hello/);
  assert.throws(() => parseLiveHello('{"type":"bye"}'), /not a live hello/);
  assert.throws(() => parseLiveHello('{"type":"hello","sampleRate":1,"channels":2,"blockFrames":4800}'), /sample rate/);
  assert.throws(() => parseLiveHello('{"type":"hello","sampleRate":48000,"channels":3,"blockFrames":4800}'), /mono or stereo/);
  assert.throws(() => parseLiveHello('{"type":"hello","sampleRate":48000,"channels":2,"blockFrames":4}'), /block size/);
  assert.throws(() => parseLiveHello('{"type":"hello","mode":"stems","stems":["vocals"],"stemChannels":2,"totalChannels":8,"sampleRate":48000,"blockFrames":4800}'), /8 channels/);
});

test('decodePcm16 reads eight interleaved channels for four-stem streams', () => {
  const frames = 2;
  const buffer = new ArrayBuffer(frames * 8 * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < frames * 8; i++) view.setInt16(i * 2, (i + 1) * 1000, true);
  const decoded = decodePcm16(buffer, 8);
  assert.equal(decoded.frames, 2);
  assert.equal(decoded.channels.length, 8);
  assert.equal(decoded.channels[0][0], 1000 / 32768);
  assert.equal(decoded.channels[7][1], 16000 / 32768);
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

test('liveStreamUrl adds source, mode and chunk options for the PC stream', () => {
  const mix = new URL(liveStreamUrl('https://pocket-remix.example.ts.net', { source: 'wasapi:3', pageHttps: true }));
  assert.equal(mix.protocol, 'wss:');
  assert.equal(mix.pathname, '/ws/live');
  assert.equal(mix.searchParams.get('source'), 'wasapi:3');
  assert.equal(mix.searchParams.get('mode'), 'mix');
  assert.equal(mix.searchParams.has('segment'), false);
  const stems = new URL(liveStreamUrl('https://pocket-remix.example.ts.net', { source: 'tone', mode: 'stems', pageHttps: true, segment: 6, overlap: 0.3 }));
  assert.equal(stems.searchParams.get('mode'), 'stems');
  assert.equal(stems.searchParams.get('segment'), '6');
  assert.equal(stems.searchParams.get('overlap'), '0.3');
  assert.equal(httpUrlForServer('https://pocket-remix.example.ts.net/path', { pageHttps: true }), 'https://pocket-remix.example.ts.net');
  assert.throws(() => httpUrlForServer('http://192.168.1.20:8000', { pageHttps: true }), /mixed content/);
  assert.equal(httpUrlForServer('http://localhost:8000', { pageHttps: true }), 'http://localhost:8000');
});

test('fetchLiveSources reads the PC source list with a fake fetch and reports errors', async () => {
  let requested = '';
  const result = await fetchLiveSources('https://pocket-remix.example.ts.net', {
    pageHttps: true,
    fetchImpl: async (url) => {
      requested = url;
      return {
        ok: true,
        async json() {
          return {
            sources: [{ id: 'tone', name: 'Test tone' }, { id: 'wasapi:1', name: 'Speakers' }, { name: 'no id' }],
            capabilities: { notes: ['Use headphones'] }
          };
        }
      };
    }
  });
  assert.equal(requested, 'https://pocket-remix.example.ts.net/api/live/sources');
  assert.deepEqual(result.sources.map((s) => s.id), ['tone', 'wasapi:1']);
  assert.deepEqual(result.capabilities.notes, ['Use headphones']);
  await assert.rejects(() => fetchLiveSources('https://x.example', { fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
});
