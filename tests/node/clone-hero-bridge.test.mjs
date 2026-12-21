import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUTING_MODES, LATENCY_STORAGE_KEY, MANUAL_SYNC_NOTE,
  normalizeRoutingMode, isPlaybackAllowed, routingNote, routingModeLabel,
  clampLatency, nudgeLatency, buildTransportReport, stemChannelKey, buildChannels,
  CloneHeroBridge
} from '../../js/clone-hero-bridge.js';
import { createGhostClient } from '../../js/ghost-client.js';

const TOKEN = 'bridge-test-token';
const SONG = {
  songId: 'song-7stem-abc',
  title: 'Seven Stem Test',
  artist: 'Tester',
  isCombinedMix: false,
  stems: [
    { id: 's1', key: 'guitar', label: 'Lead guitar', mimeType: 'audio/ogg', sizeBytes: 10, isCombinedMix: false },
    { id: 's2', key: 'rhythm', label: 'Rhythm guitar', mimeType: 'audio/ogg', sizeBytes: 10, isCombinedMix: false },
    { id: 's3', key: 'bass', label: 'Bass', mimeType: 'audio/ogg', sizeBytes: 10, isCombinedMix: false },
    { id: 's4', key: 'drums', label: 'Drums', mimeType: 'audio/ogg', sizeBytes: 10, isCombinedMix: false },
    { id: 's5', key: 'vocals', label: 'Vocals', mimeType: 'audio/ogg', sizeBytes: 10, isCombinedMix: false },
    { id: 's6', key: 'keys', label: 'Keys', mimeType: 'audio/ogg', sizeBytes: 10, isCombinedMix: false }
  ]
};

function makePerf(overrides = {}) {
  return {
    syncStatus: 'Ready',
    routingMode: 'NormalCloneHero',
    song: SONG,
    pocketRemix: null,
    note: '',
    updatedUnixMs: 1,
    ...overrides
  };
}

function makeClient(perf = makePerf()) {
  const client = {
    perf,
    calls: [],
    failStem: null,
    routingError: null,
    async getState() { client.calls.push(['getState']); return { protocol: 'ghost/v1', performance: client.perf }; },
    readEvents(_onEvent, opts) { client.calls.push(['readEvents']); return new Promise((resolve) => { opts?.signal?.addEventListener('abort', resolve, { once: true }); }); },
    async downloadPerformanceStem(songId, stemId) {
      client.calls.push(['stem', songId, stemId]);
      if (client.failStem === stemId) throw new Error('stem missing');
      return new Uint8Array([1, 2, 3]).buffer;
    },
    async setPerformanceRoutingMode(mode) {
      client.calls.push(['routing', mode]);
      if (client.routingError) throw new Error(client.routingError);
      client.perf = { ...client.perf, routingMode: mode };
      return client.perf;
    },
    async reportPerformanceTransport(report) {
      client.calls.push(['report', report]);
      return { ...client.perf, syncStatus: 'ManualSynchronization' };
    }
  };
  return client;
}

function makeEngine() {
  return {
    playing: false, plays: 0, pauses: 0, guards: [], seeked: [],
    pause() { this.pauses++; this.playing = false; },
    async play() { this.plays++; this.playing = true; },
    seek(pos) { this.seeked.push(pos); },
    setRoutingGuard(v) { this.guards.push(v); }
  };
}

function makeStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}

function makeBridge(overrides = {}) {
  const client = overrides.client || makeClient();
  const engine = overrides.engine || makeEngine();
  const loaded = [];
  const unloaded = [];
  const updates = [];
  const storage = overrides.storage || makeStorage();
  const bridge = new CloneHeroBridge({
    client, engine, storage,
    decodeStem: async (bytes) => ({ bytes: bytes.byteLength }),
    loadSong: async (channels, buffers, meta) => { loaded.push({ channels, buffers, meta }); },
    unloadSong: () => { unloaded.push(true); },
    getTransport: () => ({ songId: bridge.song?.songId || null, isPlaying: engine.playing, ended: false, positionMs: 1234, durationMs: 90000 }),
    onUpdate: (s) => updates.push(s),
    setIntervalImpl: (fn) => { bridge._testTick = fn; return 1; },
    clearIntervalImpl: () => {},
    ...overrides
  });
  return { bridge, client, engine, loaded, unloaded, updates, storage };
}

test('routing modes normalize and only Live Remix Performance allows playback', () => {
  assert.deepEqual([...ROUTING_MODES], ['NormalCloneHero', 'LiveRemixPerformance', 'Monitoring']);
  assert.equal(normalizeRoutingMode('live'), 'LiveRemixPerformance');
  assert.equal(normalizeRoutingMode('MONITORING'), 'Monitoring');
  assert.equal(normalizeRoutingMode('nonsense'), 'NormalCloneHero');
  assert.equal(isPlaybackAllowed('LiveRemixPerformance'), true);
  assert.equal(isPlaybackAllowed('NormalCloneHero'), false);
  assert.equal(isPlaybackAllowed('Monitoring'), false);
  assert.equal(routingModeLabel('LiveRemixPerformance'), 'Live Remix Performance');
  assert.match(routingNote('LiveRemixPerformance'), /clone hero song and instrument music volumes to 0/i);
  assert.match(routingNote('NormalCloneHero'), /paused and muted/i);
  assert.match(routingNote('Monitoring'), /paused and muted/i);
  assert.match(MANUAL_SYNC_NOTE, /manual synchronization only/i);
  assert.match(MANUAL_SYNC_NOTE, /drift is not measured/i);
});

test('latency clamps to the Backstage limit and nudges in steps', () => {
  assert.equal(clampLatency(-99999), -5000);
  assert.equal(clampLatency(99999), 5000);
  assert.equal(clampLatency('120.4'), 120);
  assert.equal(clampLatency('nope'), 0);
  assert.equal(nudgeLatency(4980, 50), 5000);
  assert.equal(nudgeLatency(-4980, -50), -5000);
  assert.equal(nudgeLatency(100, 10), 110);
  assert.equal(nudgeLatency(100, -50), 50);
});

test('transport report always reports manual clock and clamped latency', () => {
  const report = buildTransportReport({ songId: 'abc', isPlaying: true, positionMs: 1500.4, durationMs: 99999, latencyOffsetMs: 120 });
  assert.deepEqual(report, {
    connected: true, songId: 'abc', isPlaying: true, ended: false,
    positionMs: 1500, durationMs: 99999, latencyOffsetMs: 120, clockSource: 'manual'
  });
  const clamped = buildTransportReport({ positionMs: -50, latencyOffsetMs: 99999, connected: false });
  assert.equal(clamped.positionMs, 0);
  assert.equal(clamped.latencyOffsetMs, 5000);
  assert.equal(clamped.connected, false);
  assert.equal(clamped.clockSource, 'manual');
});

test('stem channel mapping shows only real stems and keeps a combined mix as one channel', () => {
  const channels = buildChannels(SONG);
  assert.deepEqual(channels.map((c) => c.key), ['guitar', 'rhythm', 'bass', 'drums', 'vocals', 'keys']);
  assert.equal(channels[0].label, 'Lead guitar');
  assert.equal(channels.some((c) => c.key === 'other'), false, 'no invented channel');
  const combined = buildChannels({
    songId: 'mix', title: 'Combined', isCombinedMix: true,
    stems: [{ id: 'song', key: 'song', label: 'Master mix / Backing track', isCombinedMix: true }]
  });
  assert.equal(combined.length, 1);
  assert.equal(combined[0].key, 'song');
  assert.equal(combined[0].isCombinedMix, true);
  assert.equal(stemChannelKey({ key: 'lead_guitar' }), 'guitar');
  const dup = buildChannels({ stems: [{ id: 'a', key: 'guitar' }, { id: 'b', key: 'guitar' }] });
  assert.deepEqual(dup.map((c) => c.key), ['guitar', 'guitar_2']);
});

test('connect loads the prepared song, downloads each stem with auth, and guards playback in Normal mode', async () => {
  const { bridge, engine, loaded, client } = makeBridge();
  const ok = await bridge.connect();
  assert.equal(ok, true);
  assert.equal(bridge.connected, true);
  assert.equal(loaded.length, 1);
  assert.deepEqual(loaded[0].channels.map((c) => c.key), ['guitar', 'rhythm', 'bass', 'drums', 'vocals', 'keys']);
  assert.equal(Object.keys(loaded[0].buffers).length, 6);
  assert.equal(loaded[0].meta.title, 'Seven Stem Test');
  assert.equal(loaded[0].meta.songId, SONG.songId);
  assert.deepEqual(client.calls.filter((c) => c[0] === 'stem').map((c) => c[2]), ['s1', 's2', 's3', 's4', 's5', 's6']);
  assert.equal(bridge.routingMode, 'NormalCloneHero');
  assert.equal(bridge.loadedSongId, SONG.songId);
  assert.equal(bridge.playbackBlocked, true);
  assert.equal(engine.guards.at(-1), true);
  assert.ok(engine.pauses >= 1, 'Normal mode pauses Pocket Remix after load');
  assert.equal(agent_safeGuard(engine), true);
});

function agent_safeGuard(engine) { return engine.guards.every((g) => g === true); }

test('syncStart is refused in Normal and Monitoring, and works in Live Remix Performance', async () => {
  const { bridge, engine, client } = makeBridge();
  await bridge.connect();
  const blocked = await bridge.syncStart();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'routing');
  assert.equal(engine.plays, 0);

  await bridge.setRoutingMode('Monitoring');
  assert.equal((await bridge.syncStart()).ok, false);
  assert.equal(engine.plays, 0);

  await bridge.setRoutingMode('LiveRemixPerformance');
  assert.equal(bridge.routingMode, 'LiveRemixPerformance');
  assert.equal(engine.guards.at(-1), false);
  const started = await bridge.syncStart();
  assert.equal(started.ok, true);
  assert.deepEqual(engine.seeked.slice(-1), [0]);
  assert.equal(engine.plays, 1);
  assert.equal(engine.playing, true);
  assert.deepEqual(client.calls.filter((c) => c[0] === 'routing').map((c) => c[1]), ['Monitoring', 'LiveRemixPerformance']);
});

test('setRoutingMode reverts when Backstage rejects the change', async () => {
  const { bridge, client, engine } = makeBridge();
  await bridge.connect();
  client.routingError = '400 bad mode';
  await bridge.setRoutingMode('LiveRemixPerformance');
  assert.equal(bridge.routingMode, 'NormalCloneHero');
  assert.match(bridge.error, /Could not change the routing mode/);
  assert.equal(bridge.playbackBlocked, true);
  assert.equal(engine.guards.at(-1), true);
});

test('latency is stored, nudged and reported with clockSource manual', async () => {
  const storage = makeStorage();
  const { bridge, client } = makeBridge({ storage });
  await bridge.connect();
  bridge.setLatency(120);
  bridge.nudgeLatency(10);
  assert.equal(bridge.latencyOffsetMs, 130);
  assert.equal(storage.getItem(LATENCY_STORAGE_KEY), '130');

  const { bridge: restored } = makeBridge({ storage });
  assert.equal(restored.latencyOffsetMs, 130);

  await bridge.reportNow();
  const reports = client.calls.filter((c) => c[0] === 'report').map((c) => c[1]);
  const last = reports.at(-1);
  assert.equal(last.clockSource, 'manual');
  assert.equal(last.latencyOffsetMs, 130);
  assert.equal(last.songId, SONG.songId);
  assert.equal(last.durationMs, 90000);
  assert.equal(last.positionMs, 1234);
});

test('a new prepared song cancels the older download and unloads honestly on failure', async () => {
  const { bridge, client, loaded, unloaded } = makeBridge();
  const gate = {};
  let releaseFirst;
  const originalDownload = client.downloadPerformanceStem.bind(client);
  client.downloadPerformanceStem = async (songId, stemId) => {
    if (songId === 'song-old') await new Promise((resolve) => { releaseFirst = resolve; });
    return originalDownload(songId, stemId);
  };
  const oldSong = { ...SONG, songId: 'song-old', title: 'Old song' };
  const newSong = { ...SONG, songId: 'song-new', title: 'New song', stems: [{ id: 'n1', key: 'guitar', label: 'Lead guitar' }] };
  await bridge.connect();
  loaded.length = 0;
  // Start the old load and let it block on the download gate.
  const oldLoad = bridge._applyPerformance(makePerf({ song: oldSong, routingMode: 'LiveRemixPerformance' }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  // Switch to the new song while the old download is still pending.
  await bridge._applyPerformance(makePerf({ song: newSong, routingMode: 'LiveRemixPerformance' }));
  releaseFirst();
  await oldLoad;
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(loaded.length, 1, 'only the newest song is loaded');
  assert.equal(loaded[0].meta.songId, 'song-new');
  assert.equal(bridge.song.songId, 'song-new');

  client.failStem = 'n1';
  client.perf = makePerf({ song: { ...newSong, songId: 'song-broken' }, routingMode: 'NormalCloneHero' });
  await bridge._applyPerformance(client.perf);
  assert.equal(bridge.loadedSongId, null);
  assert.match(bridge.error, /Could not load the prepared song/);
  assert.ok(unloaded.length >= 1, 'a failed load unloads the previous track');
});

test('a performance SSE event updates sync status, routing and song without polling state', async () => {
  const client = makeClient();
  const { bridge } = makeBridge({ client });
  await bridge.connect();
  assert.equal(typeof client.readEvents, 'function');
  // Simulate the SSE callback by capturing it from readEvents.
  let onEvent;
  client.readEvents = (cb) => { onEvent = cb; return new Promise(() => {}); };
  bridge._eventsAbort = null;
  bridge._startEvents();
  const combined = { songId: 'song-mix', title: 'Combined', artist: null, stems: [{ id: 'song', key: 'song', label: 'Master mix', isCombinedMix: true }], isCombinedMix: true };
  onEvent({ type: 'performance', data: JSON.stringify(makePerf({ song: combined, routingMode: 'LiveRemixPerformance', syncStatus: 'ManualSynchronization' })) });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(bridge.routingMode, 'LiveRemixPerformance');
  assert.equal(bridge.syncStatus, 'ManualSynchronization');
  assert.equal(bridge.song.songId, 'song-mix');
  assert.deepEqual(bridge.channels.map((c) => c.key), ['song']);
  assert.equal(bridge.channels[0].isCombinedMix, true);
});

test('disconnect aborts events, stops reporting, clears the guard and unloads', async () => {
  const { bridge, engine, unloaded } = makeBridge();
  await bridge.connect();
  // A disconnect event from Backstage arrives as a performance event with connected false is not
  // part of the protocol; the bridge treats a null song as unload.
  await bridge._applyPerformance(makePerf({ song: null, routingMode: 'LiveRemixPerformance', syncStatus: 'WaitingForSong' }));
  assert.equal(bridge.song, null);
  assert.ok(unloaded.length >= 1);
  bridge.disconnect();
  assert.equal(bridge.connected, false);
  assert.equal(engine.guards.at(-1), false);
});

test('ghost client performance endpoints use the token header and exact paths', async () => {
  const requests = [];
  const fetchImpl = async (url, options = {}) => {
    requests.push({ url, method: options.method || 'GET', headers: options.headers || {}, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith('/perform/song')) return new Response(JSON.stringify(SONG), { status: 200 });
    if (url.endsWith('/perform/audio/s1/1')) return new Response(new Uint8Array([9, 8, 7]), { status: 200 });
    if (url.includes('/perform/transport')) return new Response(JSON.stringify(makePerf()), { status: 200 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const client = createGhostClient({ baseUrl: 'http://127.0.0.1:5555', token: TOKEN, fetchImpl });
  assert.equal((await client.getPerformanceSong()).songId, SONG.songId);
  const bytes = await client.downloadPerformanceStem('s1', '1');
  assert.equal(bytes.byteLength, 3);
  await client.setPerformanceRoutingMode('LiveRemixPerformance');
  await client.reportPerformanceTransport({ songId: 's1', isPlaying: true, positionMs: 5, durationMs: 10, latencyOffsetMs: 20 });
  await client.getPerformanceCandidates();
  await client.selectPerformanceSong('s1');

  assert.equal(requests[0].url, 'http://127.0.0.1:5555/ghost/v1/perform/song');
  assert.equal(requests[0].headers['X-Ghost-Token'], TOKEN);
  assert.equal(requests[1].url, 'http://127.0.0.1:5555/ghost/v1/perform/audio/s1/1');
  assert.equal(requests[1].headers['X-Ghost-Token'], TOKEN);
  const routing = requests.find((r) => r.url.endsWith('/perform/routing-mode'));
  assert.deepEqual(routing.body, { mode: 'LiveRemixPerformance' });
  const transport = requests.find((r) => r.url.endsWith('/perform/transport'));
  assert.equal(transport.body.clockSource, 'manual');
  assert.equal(transport.body.latencyOffsetMs, 20);
  for (const r of requests) assert.equal(r.headers['X-Ghost-Token'], TOKEN);
  for (const r of requests) assert.equal(r.url.includes(TOKEN), false, 'token must never be in a URL');

  const notFound = createGhostClient({
    baseUrl: 'http://127.0.0.1:5555', token: TOKEN,
    fetchImpl: async () => new Response(JSON.stringify({ error: 'none' }), { status: 404 })
  });
  assert.equal(await notFound.getPerformanceSong(), null);
});
