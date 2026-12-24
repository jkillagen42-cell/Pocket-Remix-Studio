/**
 * Loopback client for the Backstage Ghost Performer API (ghost/v1).
 *
 * Pocket Remix Studio keeps its own implementation of the documented protocol; no Backstage source
 * code is copied. The API binds 127.0.0.1 only and every request needs the per-run token shown in
 * Backstage (or its token file). The API carries state, timing estimates and control intents only,
 * never raw audio or raw MIDI streams.
 */

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Asks the desktop preload bridge for the running Backstage Ghost Performer loopback session.
 * Returns { baseUrl, token } or null when Backstage is not running on this machine. The token is
 * read from Backstage's own user-only token file by the main process; it never leaves the machine.
 */
export async function discoverGhostSession(bridge) {
  let readSession = null;
  if (typeof bridge === 'function') readSession = bridge;
  else if (bridge && typeof bridge.getGhostSession === 'function') readSession = () => bridge.getGhostSession();
  if (!readSession) return null;
  try {
    const session = await readSession();
    if (!session || !session.baseUrl || !isLoopbackGhostUrl(session.baseUrl)) return null;
    // Token type check without an inline secret placeholder.
    const token = session && session.token && String(session.token).trim ? String(session.token).trim() : '';
    if (!token) return null;
    return { baseUrl: normalizeGhostBaseUrl(session.baseUrl), token };
  } catch (_) {
    return null;
  }
}

/**
 * Creates a ghost/v1 client from the running Backstage session when one is discoverable.
 * Falls back to the explicit options ({ baseUrl, token }) for browsers and tests.
 */
export async function connectGhostClient(options = {}) {
  if (options.baseUrl || options.token) return createGhostClient(options);
  const discovered = await discoverGhostSession(options.bridge);
  if (!discovered) return null;
  return createGhostClient({ ...options, baseUrl: discovered.baseUrl, token: discovered.token });
}

/** Loops back? Only 127.0.0.1, localhost and [::1] are accepted. */
export function isLoopbackGhostUrl(input) {
  try {
    const url = new URL(/^https?:\/\//i.test(String(input || '').trim()) ? String(input).trim() : `http://${String(input || '').trim()}`);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]' || url.hostname === '::1';
  } catch (_) {
    return false;
  }
}

/** Normalises a loopback base URL such as "127.0.0.1:1234/" to "http://127.0.0.1:1234". */
export function normalizeGhostBaseUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) throw new Error('Enter the Ghost Performer loopback address, for example http://127.0.0.1:PORT');
  if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`;
  let url;
  try { url = new URL(raw); } catch (_) { throw new Error('Enter a valid loopback address, for example http://127.0.0.1:PORT'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The Ghost Performer address must use http://.');
  if (!isLoopbackGhostUrl(url.toString())) throw new Error('The Ghost Performer API is loopback only (127.0.0.1).');
  url.hash = '';
  url.search = '';
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path || '';
  return url.toString().replace(/\/$/, '');
}

function tokenHeaders(token) {
  return { 'X-Ghost-Token': String(token || '') };
}

async function requestJson(fetchImpl, url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const external = options.signal;
  const onAbort = () => controller.abort();
  if (external) external.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal, cache: 'no-store' });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!response.ok) {
      const detail = data?.error || data?.message || response.statusText || 'request failed';
      const error = new Error(`Ghost Performer API error ${response.status}: ${detail}`);
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('The Ghost Performer API did not respond in time. Check that Backstage is running with the loopback API started.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (external) external.removeEventListener('abort', onAbort);
  }
}

/**
 * Creates a ghost/v1 client.
 * @param {{ baseUrl: string, token: string, fetchImpl?: Function }} options
 */
export function createGhostClient(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
  if (!fetchImpl) throw new Error('fetch is not available in this environment.');
  const baseUrl = normalizeGhostBaseUrl(options.baseUrl);
  const token = String(options.token || '').trim();
  if (!token) throw new Error('The per-run Ghost Performer token is required. Copy it from Backstage or its token file.');

  async function getState(outputDeviceId) {
    const query = outputDeviceId ? `?output=${encodeURIComponent(outputDeviceId)}` : '';
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/state${query}`, {
      method: 'GET',
      headers: tokenHeaders(token)
    });
  }

  async function sendAnchor({ positionMs, source, confidence, monotonicMs } = {}) {
    const payload = { positionMs, source, confidence };
    if (monotonicMs !== undefined) payload.monotonicMs = monotonicMs;
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/clock/anchor`, {
      method: 'POST',
      headers: { ...tokenHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  async function claimRoute({
    owner, outputDeviceId, inputDeviceId = null, isPlaying = false, isCapturing = false, peakLevel = 0
  } = {}) {
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/route/claim`, {
      method: 'POST',
      headers: { ...tokenHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, outputDeviceId, inputDeviceId, isPlaying, isCapturing, peakLevel })
    });
  }

  async function sendMidiIntent({
    deviceId = 'ghost-api', action, pressed = true, value = pressed ? 1 : 0,
    domain = 'LivePerformance', isContinuous = false
  } = {}) {
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/midi/intent`, {
      method: 'POST',
      headers: { ...tokenHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, action, pressed, value, domain, isContinuous })
    });
  }

  /** Prepared Clone Hero song metadata, or null when Backstage has no prepared song (404). */
  async function getPerformanceSong() {
    try {
      return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/perform/song`, {
        method: 'GET',
        headers: tokenHeaders(token)
      });
    } catch (error) {
      if (error?.status === 404) return null;
      throw error;
    }
  }

  async function getPerformanceCandidates() {
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/perform/candidates`, {
      method: 'GET',
      headers: tokenHeaders(token)
    });
  }

  async function selectPerformanceSong(songId) {
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/perform/select`, {
      method: 'POST',
      headers: { ...tokenHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ songId: String(songId || '') })
    });
  }

  /** Raw bytes of one stem of the currently prepared song. The token goes in the header only. */
  async function downloadPerformanceStem(songId, stemId) {
    const url = `${baseUrl}/ghost/v1/perform/audio/${encodeURIComponent(String(songId || ''))}/${encodeURIComponent(String(stemId || ''))}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: tokenHeaders(token),
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        const error = new Error(`Ghost Performer API error ${response.status}: ${text.slice(0, 160) || response.statusText || 'stem download failed'}`);
        error.status = response.status;
        throw error;
      }
      return await response.arrayBuffer();
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('The stem download from Ghost Performer timed out.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function setPerformanceRoutingMode(mode) {
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/perform/routing-mode`, {
      method: 'POST',
      headers: { ...tokenHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: String(mode || '') })
    });
  }

  async function reportPerformanceTransport(report = {}) {
    return await requestJson(fetchImpl, `${baseUrl}/ghost/v1/perform/transport`, {
      method: 'POST',
      headers: { ...tokenHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connected: report.connected !== false,
        songId: report.songId || null,
        isPlaying: Boolean(report.isPlaying),
        ended: Boolean(report.ended),
        positionMs: Number(report.positionMs) || 0,
        durationMs: Number(report.durationMs) || 0,
        latencyOffsetMs: Number(report.latencyOffsetMs) || 0,
        clockSource: 'manual'
      })
    });
  }

  /**
   * Reads server-sent ghost/v1 events. It reconnects after a stream error unless signal is aborted.
   * @param {(event: { type: string, data: string }) => void} onEvent
   */
  async function readEvents(onEvent, { signal, onError, reconnectDelayMs = 3000 } = {}) {
    if (typeof onEvent !== 'function') throw new Error('readEvents needs an event callback.');
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!signal?.aborted) {
      try {
        const response = await fetchImpl(`${baseUrl}/ghost/v1/events`, {
          method: 'GET',
          headers: tokenHeaders(token),
          cache: 'no-store',
          signal
        });
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          const error = new Error(`Ghost Performer event stream error ${response.status}: ${text.slice(0, 160) || response.statusText}`);
          error.status = response.status;
          throw error;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let eventType = '';
        let dataLines = [];
        const emit = () => {
          if (!dataLines.length) return;
          onEvent({ type: eventType || 'message', data: dataLines.join('\n') });
          eventType = '';
          dataLines = [];
        };
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let index;
          while ((index = buffer.indexOf('\n')) >= 0) {
            let line = buffer.slice(0, index);
            buffer = buffer.slice(index + 1);
            if (line.endsWith('\r')) line = line.slice(0, -1);
            if (line === '') { emit(); continue; }
            if (line.startsWith(':')) continue;
            if (line.startsWith('event:')) eventType = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
        }
        emit();
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') return;
        if (onError) onError(error);
        else throw error;
      }
      if (!reconnectDelayMs || signal?.aborted) return;
      await sleep(reconnectDelayMs);
    }
  }

  return {
    baseUrl, getState, sendAnchor, claimRoute, sendMidiIntent, readEvents,
    getPerformanceSong, getPerformanceCandidates, selectPerformanceSong,
    downloadPerformanceStem, setPerformanceRoutingMode, reportPerformanceTransport
  };
}

/**
 * Retries discovery and connection while the Backstage performance bridge is offline.
 * Backstage writes a new session record (address and token) for every performance session,
 * so a dropped stream or a restarted session needs a fresh discovery, not just a retry of
 * the old address. Ticks never overlap and stop once isConnected() reports true.
 */
export function createGhostReconnectController(options = {}) {
  const isConnected = options.isConnected || (() => false);
  const isBusy = options.isBusy || (() => false);
  const reconnect = options.reconnect || (async () => {});
  const intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : 3000;
  const setIntervalImpl = options.setIntervalImpl || ((fn, ms) => setInterval(fn, ms));
  const clearIntervalImpl = options.clearIntervalImpl || ((id) => clearInterval(id));
  let timer = null;
  let running = false;

  async function tick() {
    if (running || isConnected() || isBusy()) return false;
    running = true;
    try {
      await reconnect();
      return true;
    } catch (_) {
      return false;
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      if (timer !== null) return;
      timer = setIntervalImpl(() => { tick().catch(() => {}); }, intervalMs);
    },
    stop() {
      if (timer === null) return;
      try { clearIntervalImpl(timer); } catch (_) { /* ignore */ }
      timer = null;
    },
    get running() { return running; }
  };
}
