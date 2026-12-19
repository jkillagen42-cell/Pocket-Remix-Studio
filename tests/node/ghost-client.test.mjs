import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGhostClient, isLoopbackGhostUrl, normalizeGhostBaseUrl } from '../../js/ghost-client.js';

const TOKEN = 'test-token';

function startServer() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch (_) { body = null; }
      requests.push({ method: req.method, url: req.url, token: req.headers['x-ghost-token'], body });

      if (req.headers['x-ghost-token'] !== TOKEN) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'A valid per-run token is required.' }));
        return;
      }

      if (req.method === 'GET' && req.url.startsWith('/ghost/v1/state')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          protocol: 'ghost/v1',
          song: { name: 'Synthetic Test Song' },
          clock: { source: 'Unavailable', quality: 'Unavailable', fallback: 'NoClock' },
          route: { activeOwner: 'None', mutedOwners: [], note: 'No audio is playing to this output.' },
          devices: []
        }));
        return;
      }

      if (req.method === 'POST' && req.url === '/ghost/v1/clock/anchor') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          protocol: 'ghost/v1',
          clock: { source: body?.source || 'ManualTap', positionMs: body?.positionMs || 0 }
        }));
        return;
      }

      if (req.method === 'POST' && req.url === '/ghost/v1/route/claim') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          outputDeviceId: body?.outputDeviceId || '',
          activeOwner: 'CloneHero',
          mutedOwners: ['PocketRemix'],
          feedbackLoopRisk: false,
          clippingRisk: false,
          duplicatePlaybackPrevented: true,
          note: 'Muted other playing apps so CloneHero keeps this output.'
        }));
        return;
      }

      if (req.method === 'POST' && req.url === '/ghost/v1/midi/intent') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          accepted: true,
          reason: 'Accepted.',
          event: {
            action: body?.action,
            domain: body?.domain,
            isVirtual: true,
            value: body?.value
          }
        }));
        return;
      }

      if (req.method === 'GET' && req.url === '/ghost/v1/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        });
        res.write('event: state\ndata: {"protocol":"ghost/v1"}\n\n');
        const timer = setTimeout(() => {
          if (!res.writableEnded) res.write('event: clock\ndata: {"source":"ManualTap"}\n\n');
        }, 20);
        res.on('close', () => clearTimeout(timer));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unknown endpoint.' }));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
        requests,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

test('normalizeGhostBaseUrl accepts loopback addresses only', () => {
  assert.equal(normalizeGhostBaseUrl('127.0.0.1:1234'), 'http://127.0.0.1:1234');
  assert.equal(normalizeGhostBaseUrl('http://127.0.0.1:1234/'), 'http://127.0.0.1:1234');
  assert.equal(normalizeGhostBaseUrl('http://localhost:8080'), 'http://localhost:8080');
  assert.equal(isLoopbackGhostUrl('http://127.0.0.1:1'), true);
  assert.equal(isLoopbackGhostUrl('http://example.com:1234'), false);
  assert.throws(() => normalizeGhostBaseUrl('http://example.com:1234'), /loopback/i);
  assert.throws(() => normalizeGhostBaseUrl(''), /loopback address/i);
});

test('createGhostClient requires a token and validates the address', () => {
  assert.throws(() => createGhostClient({ baseUrl: 'http://127.0.0.1:1234', token: '' }), /token/i);
  assert.throws(() => createGhostClient({ baseUrl: 'http://example.com', token: TOKEN }), /loopback/i);
});

test('state, anchors, route claims and MIDI intents use the ghost/v1 contract', async () => {
  const harness = await startServer();
  try {
    const client = createGhostClient({ baseUrl: harness.baseUrl, token: TOKEN });

    const state = await client.getState('speakers');
    assert.equal(state.protocol, 'ghost/v1');
    assert.equal(state.song.name, 'Synthetic Test Song');
    assert.match(harness.requests[0].url, /^\/ghost\/v1\/state\?output=speakers$/);

    const clock = await client.sendAnchor({
      positionMs: 1200, source: 'AudioCorrelation', confidence: 0.9, monotonicMs: 1000
    });
    assert.equal(clock.clock.source, 'AudioCorrelation');
    assert.equal(clock.clock.positionMs, 1200);
    const anchorRequest = harness.requests.find((r) => r.url === '/ghost/v1/clock/anchor');
    assert.deepEqual(anchorRequest.body, {
      positionMs: 1200, source: 'AudioCorrelation', confidence: 0.9, monotonicMs: 1000
    });

    const route = await client.claimRoute({
      owner: 'PocketRemix', outputDeviceId: 'speakers', isPlaying: true, peakLevel: 0.4
    });
    assert.equal(route.activeOwner, 'CloneHero');
    assert.deepEqual(route.mutedOwners, ['PocketRemix']);
    const routeRequest = harness.requests.find((r) => r.url === '/ghost/v1/route/claim');
    assert.deepEqual(routeRequest.body, {
      owner: 'PocketRemix', outputDeviceId: 'speakers', inputDeviceId: null,
      isPlaying: true, isCapturing: false, peakLevel: 0.4
    });

    const intent = await client.sendMidiIntent({
      action: 'Fret1', deviceId: 'ghost-api', pressed: true, value: 0.8, domain: 'CloneHero'
    });
    assert.equal(intent.accepted, true);
    assert.equal(intent.event.action, 'Fret1');
    assert.equal(intent.event.domain, 'CloneHero');
    const intentRequest = harness.requests.find((r) => r.url === '/ghost/v1/midi/intent');
    assert.deepEqual(intentRequest.body, {
      deviceId: 'ghost-api', action: 'Fret1', pressed: true, value: 0.8,
      domain: 'CloneHero', isContinuous: false
    });

    const wrong = createGhostClient({ baseUrl: harness.baseUrl, token: 'wrong-token' });
    await assert.rejects(() => wrong.getState(), /401/);
  } finally {
    await harness.close();
  }
});

test('event stream reads server-sent events and stops when aborted', async () => {
  const harness = await startServer();
  try {
    const client = createGhostClient({ baseUrl: harness.baseUrl, token: TOKEN });
    const controller = new AbortController();
    const events = [];
    const done = client.readEvents((event) => {
      events.push(event);
      if (events.length >= 2) controller.abort();
    }, { signal: controller.signal, reconnectDelayMs: 0 });
    const guard = setTimeout(() => controller.abort(), 3000);
    try {
      await done;
    } finally {
      clearTimeout(guard);
    }
    assert.equal(events.length, 2);
    assert.equal(events[0].type, 'state');
    assert.match(events[0].data, /ghost\/v1/);
    assert.equal(events[1].type, 'clock');
    assert.match(events[1].data, /ManualTap/);
  } finally {
    await harness.close();
  }
});
