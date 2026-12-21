/**
 * Clone Hero performance bridge E2E checks for Pocket Remix Studio.
 * Runs a local static server for the app and a mock ghost/v1 server that follows the
 * Backstage performance protocol (token auth, OPTIONS preflight, prepared song, stems,
 * SSE performance events, routing modes and manual transport reports).
 *
 * Run: npx playwright install chromium && node tests/e2e/clone-hero-e2e.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const TOKEN = 'e2e-ghost-token-123';
const badToken = 'e2e-ghost-token-WRONG';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8'
};

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function resolvePath(rawUrl) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(rawUrl, 'http://127.0.0.1').pathname); }
  catch (_) { return null; }
  if (pathname === '/') pathname = '/index.html';
  const full = path.normalize(path.join(root, pathname));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  if (full.includes(`${path.sep}node_modules${path.sep}`) || full.includes(`${path.sep}.git${path.sep}`)) return null;
  return full;
}

function startStaticServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const filePath = resolvePath(req.url || '/');
      if (!filePath) { res.writeHead(404); res.end('Not found'); return; }
      let stat;
      try { stat = await fsp.stat(filePath); } catch (_) { res.writeHead(404); res.end('Not found'); return; }
      const target = stat.isDirectory() ? path.join(filePath, 'index.html') : filePath;
      let data;
      try { data = await fsp.readFile(target); } catch (_) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, {
        'content-type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500); res.end(String(err?.message || err));
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}

/** Short stereo 16-bit PCM WAV with a sine tone, so Chromium can decode real stem audio. */
function makeWav(freq, seconds = 1.6, sampleRate = 22050) {
  const frames = Math.floor(seconds * sampleRate);
  const dataBytes = frames * 2 * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.22 * 32767);
    buf.writeInt16LE(v, 44 + i * 4);
    buf.writeInt16LE(v, 46 + i * 4);
  }
  return buf;
}

const SONGS = {
  'seven-stem-song': {
    songId: 'seven-stem-song', title: 'Seven Stem Test', artist: 'Bridge Tester', album: 'E2E',
    charter: 'E2E', year: '2026', genre: 'Test', durationMs: 1600, sourceKind: 'folder',
    chartHash: 'abcdef123456', chartFileName: 'notes.chart', isCombinedMix: false, note: '',
    stems: [
      { id: 'st-guitar', key: 'guitar', label: 'Lead guitar', fileName: 'guitar.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: false },
      { id: 'st-rhythm', key: 'rhythm', label: 'Rhythm guitar', fileName: 'rhythm.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: false },
      { id: 'st-bass', key: 'bass', label: 'Bass', fileName: 'bass.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: false },
      { id: 'st-drums', key: 'drums', label: 'Drums', fileName: 'drums.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: false },
      { id: 'st-vocals', key: 'vocals', label: 'Vocals', fileName: 'vocals.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: false },
      { id: 'st-keys', key: 'keys', label: 'Keys', fileName: 'keys.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: false }
    ]
  },
  'combined-song': {
    songId: 'combined-song', title: 'Combined Chart', artist: 'Bridge Tester', album: 'E2E',
    charter: 'E2E', year: '2026', genre: 'Test', durationMs: 1600, sourceKind: 'sng',
    chartHash: 'fedcba654321', chartFileName: 'song.sng', isCombinedMix: true, note: '',
    stems: [
      { id: 'st-song', key: 'song', label: 'Master mix / Backing track', fileName: 'song.wav', mimeType: 'audio/wav', sizeBytes: 1, isCombinedMix: true }
    ]
  }
};
const FREQ = { guitar: 220, rhythm: 277, bass: 110, drums: 440, vocals: 330, keys: 523, song: 196 };
const wavByStem = {};
for (const song of Object.values(SONGS)) {
  for (const stem of song.stems) wavByStem[stem.id] = makeWav(FREQ[stem.key] || 200);
}

function startGhostServer() {
  const mock = { routingMode: 'NormalCloneHero', preparedSongId: 'seven-stem-song', transports: [], sse: new Set(), requests: [] };
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'X-Ghost-Token, Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  };
  const performance = () => {
    const last = mock.transports.at(-1);
    let syncStatus = 'Ready';
    if (!mock.preparedSongId) syncStatus = 'WaitingForSong';
    else if (mock.routingMode === 'LiveRemixPerformance' && last?.isPlaying) syncStatus = 'ManualSynchronization';
    return {
      syncStatus, routingMode: mock.routingMode,
      song: mock.preparedSongId ? SONGS[mock.preparedSongId] : null,
      pocketRemix: last || null, note: '', updatedUnixMs: Date.now()
    };
  };
  const state = () => ({
    protocol: 'ghost/v1', song: { title: mock.preparedSongId ? SONGS[mock.preparedSongId].title : '', artist: 'Bridge Tester' },
    clock: { positionMs: 0, source: 'None', confidence: 0 }, route: { activeOwner: 'CloneHero', mutedOwners: [] },
    devices: [], performance: performance()
  });
  const broadcast = () => {
    const frame = `event: performance\ndata: ${JSON.stringify(performance())}\n\n`;
    for (const res of mock.sse) { try { res.write(frame); } catch (_) { /* closed */ } }
  };
  const json = (res, status, body) => {
    res.writeHead(status, { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    mock.requests.push({ method: req.method, path: pathname, token: req.headers['x-ghost-token'] || '' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    if (pathname.startsWith('/ghost/v1/')) {
      const token = req.headers['x-ghost-token'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (token !== TOKEN) { json(res, 401, { error: 'Invalid or missing Ghost token.' }); return; }
    }
    if (req.method === 'GET' && pathname === '/ghost/v1/state') { json(res, 200, state()); return; }
    if (req.method === 'GET' && pathname === '/ghost/v1/events') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      mock.sse.add(res);
      req.on('close', () => mock.sse.delete(res));
      return;
    }
    if (req.method === 'GET' && pathname === '/ghost/v1/perform/song') {
      if (!mock.preparedSongId) { json(res, 404, { error: 'No prepared song.' }); return; }
      json(res, 200, SONGS[mock.preparedSongId]);
      return;
    }
    if (req.method === 'GET' && pathname === '/ghost/v1/perform/candidates') {
      json(res, 200, Object.values(SONGS).map((s) => ({
        songId: s.songId, title: s.title, artist: s.artist, album: s.album, charter: s.charter, year: s.year,
        sourceKind: s.sourceKind, chartHash: s.chartHash, stemCount: s.stems.length, isCombinedMix: s.isCombinedMix, sourceLabel: s.charter
      })));
      return;
    }
    if (req.method === 'POST' && pathname === '/ghost/v1/perform/select') {
      const body = JSON.parse(await readBody(req) || '{}');
      const song = SONGS[body.songId];
      if (!song) { json(res, 404, { error: 'Unknown chart.' }); return; }
      mock.preparedSongId = song.songId;
      broadcast();
      json(res, 200, song);
      return;
    }
    if (req.method === 'POST' && pathname === '/ghost/v1/perform/routing-mode') {
      const body = JSON.parse(await readBody(req) || '{}');
      if (!['NormalCloneHero', 'LiveRemixPerformance', 'Monitoring'].includes(body.mode)) {
        json(res, 400, { error: 'mode must be NormalCloneHero, LiveRemixPerformance or Monitoring.' });
        return;
      }
      mock.routingMode = body.mode;
      broadcast();
      json(res, 200, performance());
      return;
    }
    if (req.method === 'POST' && pathname === '/ghost/v1/perform/transport') {
      const body = JSON.parse(await readBody(req) || '{}');
      if (typeof body.positionMs !== 'number' || typeof body.durationMs !== 'number') {
        json(res, 400, { error: 'positionMs and durationMs are required numbers.' });
        return;
      }
      mock.transports.push(body);
      json(res, 200, performance());
      return;
    }
    if (req.method === 'GET' && pathname.startsWith('/ghost/v1/perform/audio/')) {
      const parts = pathname.slice('/ghost/v1/perform/audio/'.length).split('/');
      const [songId, stemId] = parts.map(decodeURIComponent);
      const song = SONGS[mock.preparedSongId];
      if (!song || song.songId !== songId || !song.stems.some((s) => s.id === stemId)) {
        json(res, 404, { error: 'Stem not found for the prepared song.' });
        return;
      }
      const wav = wavByStem[stemId];
      res.writeHead(200, { ...cors, 'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store' });
      res.end(wav);
      return;
    }
    json(res, 404, { error: 'Unknown endpoint.' });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, mock, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const staticSrv = await startStaticServer();
const ghost = await startGhostServer();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PRS_CHROMIUM_PATH || undefined,
  args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--disable-dev-shm-usage']
});

try {
  // Protocol checks on the mock server: auth and CORS preflight.
  const preflight = await fetch(`${ghost.baseUrl}/ghost/v1/perform/song`, { method: 'OPTIONS' });
  check(preflight.status === 204, `OPTIONS preflight should be 204, got ${preflight.status}`);
  check(preflight.headers.get('access-control-allow-origin') === '*', 'OPTIONS must allow any origin');
  check((preflight.headers.get('access-control-allow-headers') || '').toLowerCase().includes('x-ghost-token'), 'OPTIONS must allow the token header');
  const unauthorized = await fetch(`${ghost.baseUrl}/ghost/v1/state`, { headers: { 'X-Ghost-Token': badToken } });
  check(unauthorized.status === 401, `Bad token should give 401, got ${unauthorized.status}`);

  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' });
  await context.addInitScript(({ baseUrl, token }) => {
    window.prsDesktop = {
      isDesktop: false,
      getGhostSession: async () => ({ baseUrl, token })
    };
  }, { baseUrl: ghost.baseUrl, token: TOKEN });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') console.log('[browser console error]', msg.text()); });

  console.log('1/9 Boot, connect and load the prepared 6-stem chart…');
  await page.goto(`${staticSrv.baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.pocketRemixStudio?.midi), null, { timeout: 30000 });
  await page.click('#btnLaunch');
  await page.waitForFunction(() => Boolean(window.pocketRemixStudio?.state?.launched), null, { timeout: 60000 });
  await page.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return Boolean(api?.cloneHeroBridge?.connected && api.cloneHeroBridge.loadedSongId === 'seven-stem-song');
  }, null, { timeout: 60000 });

  const loaded = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const bridge = api.cloneHeroBridge;
    return {
      routingMode: bridge.routingMode,
      loadedSongId: bridge.loadedSongId,
      channelKeys: [...api.state.channelKeys],
      strips: Array.from(document.querySelectorAll('#channelStrips .strip')).map((el) => el.dataset.stem),
      stripLabels: Array.from(document.querySelectorAll('#channelStrips .strip strong')).map((el) => el.textContent),
      origin: api.state.currentTrack?.origin,
      engineChannels: [...api.engine.channelKeys],
      engineLoaded: api.engine.loaded,
      enginePlaying: api.engine.playing,
      routingGuard: api.engine.routingGuard,
      playbackBlocked: bridge.playbackBlocked,
      connectionBadge: document.getElementById('ghostConnectionBadge')?.textContent,
      ghostSong: document.getElementById('ghostSong')?.textContent,
      ghostChannels: document.getElementById('ghostChannels')?.textContent,
      routingOptions: Array.from(document.querySelectorAll('#ghostRoutingMode option')).map((o) => o.value),
      routingNote: document.getElementById('ghostRoutingNote')?.textContent,
      manualNote: document.getElementById('ghostNote')?.textContent,
      fxTargets: Array.from(document.querySelectorAll('#fxTargets .fx-target-btn')).map((b) => b.dataset.target),
      syncDisabled: document.getElementById('btnGhostSyncStart')?.disabled
    };
  });
  check(loaded.loadedSongId === 'seven-stem-song', `Unexpected loaded song ${loaded.loadedSongId}`);
  check(loaded.origin === 'clonehero', `Expected clonehero origin, got ${loaded.origin}`);
  check(JSON.stringify(loaded.channelKeys) === JSON.stringify(['guitar', 'rhythm', 'bass', 'drums', 'vocals', 'keys']), `Unexpected channels ${loaded.channelKeys}`);
  check(JSON.stringify(loaded.strips) === JSON.stringify(loaded.channelKeys), `Mixer strips ${loaded.strips} do not match real stems ${loaded.channelKeys}`);
  check(loaded.stripLabels.includes('Lead guitar') && loaded.stripLabels.includes('Rhythm guitar') && loaded.stripLabels.includes('Keys'), `Missing original instrument labels: ${loaded.stripLabels}`);
  check(!loaded.stripLabels.includes('Other'), 'The chart has no other stem; no channel may be invented');
  check(JSON.stringify(loaded.engineChannels) === JSON.stringify(loaded.channelKeys), `Engine channels ${loaded.engineChannels} differ from chart`);
  check(loaded.engineLoaded, 'Engine should have the prepared song loaded');
  check(loaded.connectionBadge === 'CONNECTED', `Badge should show CONNECTED, got ${loaded.connectionBadge}`);
  check(/Seven Stem Test/.test(loaded.ghostSong), `Panel song text missing title: ${loaded.ghostSong}`);
  check(/Lead guitar/.test(loaded.ghostChannels) && /Keys/.test(loaded.ghostChannels), `Panel channel list wrong: ${loaded.ghostChannels}`);
  check(JSON.stringify(loaded.routingOptions) === JSON.stringify(['NormalCloneHero', 'LiveRemixPerformance', 'Monitoring']), `Routing options wrong: ${loaded.routingOptions}`);
  check(/Manual synchronization only/i.test(loaded.manualNote || ''), `Manual sync note missing: ${loaded.manualNote}`);
  check(/no automatic clock/i.test(loaded.manualNote || '') && /drift is not measured/i.test(loaded.manualNote || ''), 'Honesty text is incomplete');
  check(loaded.fxTargets.includes('guitar') && loaded.fxTargets.includes('rhythm') && loaded.fxTargets.includes('keys'), `FX targets missing dynamic channels: ${loaded.fxTargets}`);
  check(loaded.routingMode === 'NormalCloneHero', `Expected default Normal Clone Hero, got ${loaded.routingMode}`);
  check(loaded.playbackBlocked && loaded.routingGuard, 'Normal Clone Hero must mute Pocket Remix track output');
  check(!loaded.enginePlaying, 'Normal Clone Hero must keep Pocket Remix paused');
  check(loaded.syncDisabled === true, 'Sync start should be disabled while playback is blocked');

  console.log('2/9 Routing protection and duplicate-playback guard in Normal mode…');
  await page.click('#btnPlay');
  await page.waitForTimeout(250);
  const normalGuard = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    return { playing: api.engine.playing, toast: document.getElementById('toast')?.textContent || '' };
  });
  check(normalGuard.playing === false, 'Play button must not start a Clone Hero track in Normal mode');
  check(/paused and muted|Clone Hero/i.test(normalGuard.toast), `Routing note was not shown: ${normalGuard.toast}`);
  const blockedStart = await page.evaluate(() => window.pocketRemixStudio.cloneHeroBridge.syncStart());
  check(blockedStart.ok === false && blockedStart.reason === 'routing', `syncStart must be refused in Normal mode: ${JSON.stringify(blockedStart)}`);

  console.log('3/9 Live Remix Performance enables manual sync start…');
  await page.selectOption('#ghostRoutingMode', 'LiveRemixPerformance');
  await page.waitForFunction(() => window.pocketRemixStudio.cloneHeroBridge?.routingMode === 'LiveRemixPerformance', null, { timeout: 15000 });
  const liveState = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    return {
      routingGuard: api.engine.routingGuard,
      syncDisabled: document.getElementById('btnGhostSyncStart')?.disabled,
      note: document.getElementById('ghostRoutingNote')?.textContent || ''
    };
  });
  check(liveState.routingGuard === false, 'Live mode must unmute the Pocket Remix track output');
  check(liveState.syncDisabled === false, 'Sync start should be enabled after the song loads in Live mode');
  check(/Clone Hero settings/i.test(liveState.note) && /two copies/i.test(liveState.note), `Live mode routing note must tell the user to lower Clone Hero music: ${liveState.note}`);
  await page.click('#btnGhostSyncStart');
  await page.waitForFunction(() => window.pocketRemixStudio.engine.playing === true, null, { timeout: 10000 });
  const afterStart = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    await api.cloneHeroBridge.reportNow();
    return {
      playing: api.engine.playing,
      position: api.engine.getSourcePos(),
      reports: 0
    };
  });
  check(afterStart.playing, 'Sync start did not start Pocket Remix');
  check(afterStart.position >= 0, 'Position should be readable after sync start');
  const firstReport = ghost.mock.transports.at(-1);
  check(firstReport && firstReport.clockSource === 'manual', `Transport report must be manual: ${JSON.stringify(firstReport)}`);
  check(firstReport.isPlaying === true, 'Transport report should say Pocket Remix is playing');
  check(firstReport.songId === 'seven-stem-song', `Transport report songId wrong: ${firstReport.songId}`);
  check(firstReport.durationMs > 500, `Transport report durationMs wrong: ${firstReport.durationMs}`);

  console.log('4/9 Latency slider, nudges, persistence and transport report…');
  const latency = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    const slider = document.getElementById('ghostLatency');
    slider.value = '120';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    const afterSlider = api.cloneHeroBridge.latencyOffsetMs;
    document.getElementById('btnGhostNudgePlus10').click();
    document.getElementById('btnGhostNudgePlus50').click();
    document.getElementById('btnGhostNudgeMinus10').click();
    await api.cloneHeroBridge.reportNow();
    return {
      afterSlider,
      final: api.cloneHeroBridge.latencyOffsetMs,
      out: document.getElementById('ghostLatencyOut')?.textContent,
      stored: localStorage.getItem('prs_clonehero_latency_v1')
    };
  });
  check(latency.afterSlider === 120, `Slider did not set 120 ms: ${latency.afterSlider}`);
  check(latency.final === 170, `Nudges should give 170 ms, got ${latency.final}`);
  check(latency.out === '+170 ms', `Latency output wrong: ${latency.out}`);
  check(latency.stored === '170', `Latency was not saved: ${latency.stored}`);
  const latencyReport = ghost.mock.transports.at(-1);
  check(latencyReport.latencyOffsetMs === 170, `Report latency wrong: ${latencyReport.latencyOffsetMs}`);
  check(latencyReport.clockSource === 'manual', 'Report clockSource must stay manual');

  console.log('5/9 Per-channel mute, solo, FX and MIDI profile…');
  await page.click('#channelStrips .strip[data-stem="guitar"] .mute-btn');
  await page.click('#channelStrips .strip[data-stem="bass"] .solo-btn');
  const mixer = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const gains = {};
    for (const key of api.state.channelKeys) gains[key] = api.engine.faderGains[key] ? 1 : 0;
    return {
      guitarMuted: api.state.stems.guitar.muted,
      bassSolo: api.state.stems.bass.solo,
      gains,
      guitarRack: Boolean(api.state.racks.guitar),
      allChannelsHaveNodes: Object.values(gains).every((v) => v === 1)
    };
  });
  check(mixer.guitarMuted === true, 'Guitar mute button did not toggle state');
  check(mixer.bassSolo === true, 'Bass solo button did not toggle state');
  check(mixer.allChannelsHaveNodes, 'Every original channel needs its own audio nodes');
  check(mixer.guitarRack, 'Guitar channel has no effects rack');
  await page.click('#fxTargets .fx-target-btn[data-target="guitar"]');
  const fx = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    const input = document.querySelector('.fx-card[data-effect="reverb"] input[type="range"]');
    input.value = '40';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { target: api.state.activeTarget, reverb: api.state.racks.guitar.reverb };
  });
  check(fx.target === 'guitar', `FX target did not switch to guitar: ${fx.target}`);
  check(Math.abs(fx.reverb - 0.4) < 1e-6, `Guitar reverb not 0.4: ${fx.reverb}`);

  const profiles = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    document.getElementById('ghostPanel').scrollIntoView();
    return {
      options: document.querySelectorAll('#midiProfileSelect option').length,
      ids: Array.from(document.querySelectorAll('#midiProfileSelect option')).map((o) => o.value || o.textContent)
    };
  });
  check(profiles.options === 5, `Expected 5 built-in MIDI profiles, got ${profiles.options}`);
  const midi = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    api.midi.selectProfile('lx25-clonehero');
    const profile = api.midi.activeProfile();
    const input = document.querySelector('input[data-midi-knob="knob1"]');
    input.value = '64';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { id: profile?.id, knob1: profile?.logicalActions?.knob1, knob2: profile?.logicalActions?.knob2, guitarVolume: api.state.stems.guitar.fader };
  });
  check(midi.id === 'lx25-clonehero', `Clone Hero profile did not activate: ${midi.id}`);
  check(midi.knob1 === 'stem.volume:guitar' && midi.knob2 === 'stem.volume:rhythm', `Clone Hero knob actions wrong: ${midi.knob1}, ${midi.knob2}`);
  check(Math.abs(midi.guitarVolume - 64 / 127) < 1e-6, `Knob 1 did not control lead guitar volume: ${midi.guitarVolume}`);
  await page.evaluate(() => { const btn = document.getElementById('btnGhostPause'); btn.scrollIntoView(); btn.click(); });
  await page.waitForFunction(() => window.pocketRemixStudio.engine.playing === false, null, { timeout: 10000 });

  console.log('6/9 Monitoring mode pauses, mutes and blocks playback again…');
  await page.selectOption('#ghostRoutingMode', 'Monitoring');
  await page.waitForFunction(() => window.pocketRemixStudio.cloneHeroBridge?.routingMode === 'Monitoring', null, { timeout: 15000 });
  const monitoring = await page.evaluate(async () => {
    const api = window.pocketRemixStudio;
    await api.engine.play().catch(() => {});
    const start = await api.cloneHeroBridge.syncStart();
    return { guard: api.engine.routingGuard, playingAfterForce: api.engine.playing, startOk: start.ok, reason: start.reason };
  });
  check(monitoring.guard === true, 'Monitoring mode must mute the Pocket Remix track output');
  check(monitoring.startOk === false && monitoring.reason === 'routing', 'Monitoring mode must refuse sync start');

  console.log('7/9 A combined-mix chart becomes one Master mix channel…');
  await page.evaluate(async () => { await window.pocketRemixStudio.ghostClient.selectPerformanceSong('combined-song'); });
  await page.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return api.cloneHeroBridge?.song?.songId === 'combined-song' && api.cloneHeroBridge.loadedSongId === 'combined-song';
  }, null, { timeout: 30000 });
  const combined = await page.evaluate(() => {
    const api = window.pocketRemixStudio;
    return {
      channelKeys: [...api.state.channelKeys],
      engineChannels: [...api.engine.channelKeys],
      strips: Array.from(document.querySelectorAll('#channelStrips .strip')).map((el) => el.dataset.stem),
      labels: Array.from(document.querySelectorAll('#channelStrips .strip strong')).map((el) => el.textContent),
      ghostChannels: document.getElementById('ghostChannels')?.textContent,
      isCombinedMix: api.state.currentTrack?.isCombinedMix,
      songTitle: document.getElementById('ghostSong')?.textContent
    };
  });
  check(JSON.stringify(combined.channelKeys) === JSON.stringify(['song']), `Combined chart must have one channel, got ${combined.channelKeys}`);
  check(JSON.stringify(combined.strips) === JSON.stringify(['song']), `Strips should be one Master mix, got ${combined.strips}`);
  check(/Master mix/i.test(combined.labels[0] || ''), `Combined label missing Master mix: ${combined.labels}`);
  check(combined.isCombinedMix === true, 'Combined flag not set on the loaded track');
  check(/Combined Chart/.test(combined.songTitle || ''), `Panel should show the combined chart title: ${combined.songTitle}`);
  check(!combined.labels.some((l) => /guitar|vocals|drums|bass/i.test(l)), `Combined chart must not invent instrument channels: ${combined.labels}`);

  console.log('8/9 Switching back to a multi-stem chart recreates the dynamic channels…');
  await page.evaluate(async () => { await window.pocketRemixStudio.ghostClient.selectPerformanceSong('seven-stem-song'); });
  await page.waitForFunction(() => {
    const api = window.pocketRemixStudio;
    return api.cloneHeroBridge?.loadedSongId === 'seven-stem-song' && api.state.channelKeys.length === 6;
  }, null, { timeout: 30000 });
  const back = await page.evaluate(() => ({
    strips: Array.from(document.querySelectorAll('#channelStrips .strip')).map((el) => el.dataset.stem),
    engineChannels: [...window.pocketRemixStudio.engine.channelKeys]
  }));
  check(back.strips.length === 6 && back.engineChannels.length === 6, `Expected 6 channels after switching back: ${back.strips}`);
  check(back.strips.includes('keys') && back.strips.includes('guitar'), `Switching back lost dynamic channels: ${back.strips}`);

  console.log('9/9 No page errors and no token in URLs…');
  check(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
  for (const req of ghost.mock.requests) {
    check(!req.path.includes(TOKEN), `Token leaked into a request path: ${req.path}`);
  }
  check(ghost.mock.requests.some((r) => r.path.startsWith('/ghost/v1/perform/audio/') && r.token === TOKEN), 'Stem downloads must send the token header');
  console.log('PASS — Clone Hero bridge E2E (9 sections)');
} finally {
  await browser.close().catch(() => {});
  for (const res of ghost.mock.sse) { try { res.end(); } catch (_) { /* closed */ } }
  ghost.server.close();
  staticSrv.server.close();
}
