/**
 * Clone Hero performance bridge for Pocket Remix Studio.
 *
 * Uses the authenticated loopback ghost/v1 performance endpoints. Backstage prepares one
 * Clone Hero chart at a time and serves only its real original audio files. Pocket Remix
 * never invents missing stems, never edits Clone Hero and never claims automatic sync:
 * synchronization is manual (Sync start, pause, latency offset and nudges) and the report
 * always says clockSource: "manual".
 */

export const ROUTING_MODES = Object.freeze(['NormalCloneHero', 'LiveRemixPerformance', 'Monitoring']);
export const LATENCY_STORAGE_KEY = 'prs_clonehero_latency_v1';
export const LATENCY_MIN_MS = -5000;
export const LATENCY_MAX_MS = 5000;
export const MANUAL_SYNC_NOTE = 'Manual synchronization only — no automatic clock; drift is not measured.';

const CHANNEL_STYLES = {
  guitar: { name: 'Lead guitar', short: 'LEAD', color: '#ff4d8d' },
  rhythm: { name: 'Rhythm guitar', short: 'RHY', color: '#ff7b54' },
  bass: { name: 'Bass', short: 'BAS', color: '#4d8bff' },
  drums: { name: 'Drums', short: 'DRM', color: '#ffb020' },
  drums_1: { name: 'Drums 1', short: 'D1', color: '#ffb020' },
  drums_2: { name: 'Drums 2', short: 'D2', color: '#f59e0b' },
  drums_3: { name: 'Drums 3', short: 'D3', color: '#eab308' },
  drums_4: { name: 'Drums 4', short: 'D4', color: '#facc15' },
  vocals: { name: 'Vocals', short: 'VOC', color: '#a07bff' },
  vocals_1: { name: 'Vocals 1', short: 'V1', color: '#a07bff' },
  vocals_2: { name: 'Vocals 2', short: 'V2', color: '#c084fc' },
  keys: { name: 'Keys', short: 'KEY', color: '#39d5f2' },
  song: { name: 'Master mix', short: 'MIX', color: '#2ee6b6' },
  crowd: { name: 'Crowd', short: 'CRW', color: '#94a3b8' },
  other: { name: 'Other', short: 'OTH', color: '#2ee6b6' }
};

export function normalizeRoutingMode(value) {
  if (ROUTING_MODES.includes(value)) return value;
  const text = String(value || '').toLowerCase();
  if (text === 'liveremixperformance' || text === 'live' || text === 'live-remix') return 'LiveRemixPerformance';
  if (text === 'monitoring' || text === 'monitor') return 'Monitoring';
  return 'NormalCloneHero';
}

/** Only Live Remix Performance lets Pocket Remix play the prepared Clone Hero track. */
export function isPlaybackAllowed(mode) {
  return normalizeRoutingMode(mode) === 'LiveRemixPerformance';
}

export function clampLatency(ms) {
  const n = Math.round(Number(ms) || 0);
  return Math.max(LATENCY_MIN_MS, Math.min(LATENCY_MAX_MS, n));
}

export function nudgeLatency(current, delta) {
  return clampLatency(clampLatency(current) + (Number(delta) || 0));
}

export function routingNote(mode) {
  const normalized = normalizeRoutingMode(mode);
  if (normalized === 'LiveRemixPerformance') {
    return 'Live Remix Performance: Pocket Remix may play. Set Clone Hero song and instrument music volumes to 0 in Clone Hero settings to avoid hearing two copies.';
  }
  if (normalized === 'Monitoring') {
    return 'Monitoring: Pocket Remix stays paused and muted. Clone Hero owns playback.';
  }
  return 'Normal Clone Hero: Pocket Remix stays paused and muted. Clone Hero owns playback.';
}

export function routingModeLabel(mode) {
  const normalized = normalizeRoutingMode(mode);
  if (normalized === 'LiveRemixPerformance') return 'Live Remix Performance';
  if (normalized === 'Monitoring') return 'Monitoring';
  return 'Normal Clone Hero';
}

/** Channel key used in the app mixer for one Backstage stem. Combined mixes stay one channel. */
export function stemChannelKey(stem, index = 0) {
  if (stem?.isCombinedMix) return 'song';
  const raw = String(stem?.key || stem?.id || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
  if (!raw || raw === 'mix' || raw === 'master' || raw === 'combined' || raw === 'song') return 'song';
  if (raw === 'lead' || raw === 'lead_guitar') return 'guitar';
  if (raw === 'rhythm_guitar') return 'rhythm';
  if (raw === 'drum') return 'drums';
  if (raw === 'vocal') return 'vocals';
  if (raw === 'key') return 'keys';
  return raw || `stem_${index + 1}`;
}

export function channelStyle(key, label, fallbackIndex = 0) {
  const base = CHANNEL_STYLES[key] || {
    name: label || key || `Channel ${fallbackIndex + 1}`,
    short: String(label || key || 'CH').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'CH',
    color: ['#39d5f2', '#4d8bff', '#a07bff', '#ff4d8d', '#ff7b54', '#ffb020', '#2ee6b6'][fallbackIndex % 7]
  };
  return {
    name: (base.name === 'Master mix' || base.name === 'Other') && label ? label : base.name,
    short: base.short,
    color: base.color
  };
}

/** Map the prepared song's real stems to unique mixer channel keys. Never adds missing stems. */
export function buildChannels(song) {
  const stems = Array.isArray(song?.stems) ? song.stems : [];
  const used = new Set();
  const out = [];
  for (let i = 0; i < stems.length; i++) {
    const stem = stems[i];
    if (!stem || !stem.id) continue;
    let key = stemChannelKey(stem, i);
    if (used.has(key)) {
      let n = 2;
      while (used.has(`${key}_${n}`)) n++;
      key = `${key}_${n}`;
    }
    used.add(key);
    const style = channelStyle(key, stem.label, i);
    out.push({
      key,
      id: String(stem.id),
      label: stem.label || style.name,
      name: style.name,
      short: style.short,
      color: style.color,
      mimeType: stem.mimeType || 'application/octet-stream',
      sizeBytes: Number(stem.sizeBytes) || 0,
      isCombinedMix: Boolean(stem.isCombinedMix || song?.isCombinedMix)
    });
  }
  return out;
}

/** Report Pocket Remix's own transport. clockSource is always "manual". */
export function buildTransportReport(input = {}) {
  return {
    connected: input.connected !== false,
    songId: input.songId || null,
    isPlaying: Boolean(input.isPlaying),
    ended: Boolean(input.ended),
    positionMs: Math.max(0, Math.round(Number(input.positionMs) || 0)),
    durationMs: Math.max(0, Math.round(Number(input.durationMs) || 0)),
    latencyOffsetMs: clampLatency(input.latencyOffsetMs),
    clockSource: 'manual'
  };
}

function readStoredLatency(storage) {
  try {
    const raw = storage?.getItem?.(LATENCY_STORAGE_KEY);
    return raw == null ? 0 : clampLatency(Number(raw));
  } catch (_) {
    return 0;
  }
}

function writeStoredLatency(storage, value) {
  try { storage?.setItem?.(LATENCY_STORAGE_KEY, String(clampLatency(value))); } catch (_) { /* ignore */ }
}

function sameSong(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.songId !== b.songId) return false;
  const ka = (a.stems || []).map((s) => `${s.id}:${s.key}`).join('|');
  const kb = (b.stems || []).map((s) => `${s.id}:${s.key}`).join('|');
  return ka === kb;
}

/**
 * Live controller. Injected callbacks keep it testable in Node without DOM or Web Audio.
 *  - client: ghost/v1 client (ghost-client.js)
 *  - engine: needs pause(), seek(ms|0), play(), setRoutingGuard(boolean)
 *  - loadSong(channels, buffers, meta), unloadSong(), decodeStem(arrayBuffer, mimeType)
 *  - getTransport(): { songId, isPlaying, ended, positionMs, durationMs }
 */
export class CloneHeroBridge {
  constructor(options = {}) {
    this.client = options.client || null;
    this.engine = options.engine || null;
    this.decodeStem = options.decodeStem || null;
    this.loadSong = options.loadSong || null;
    this.unloadSong = options.unloadSong || null;
    this.getTransport = options.getTransport || (() => ({}));
    this.storage = options.storage !== undefined ? options.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    this.onUpdate = typeof options.onUpdate === 'function' ? options.onUpdate : () => {};
    this.setIntervalImpl = options.setIntervalImpl || ((fn, ms) => setInterval(fn, ms));
    this.clearIntervalImpl = options.clearIntervalImpl || ((id) => clearInterval(id));
    this.reportIntervalMs = Number(options.reportIntervalMs) || 750;

    this.connected = false;
    this.connecting = false;
    this.song = null;
    this.channels = [];
    this.loadedSongId = null;
    this.routingMode = 'NormalCloneHero';
    this.latencyOffsetMs = readStoredLatency(this.storage);
    this.syncStatus = 'WaitingForSong';
    this.note = '';
    this.backstageNote = '';
    this.error = '';
    this.loading = false;
    this._loadSeq = 0;
    this._eventsAbort = null;
    this._reportTimer = null;
    this._closed = false;
  }

  _emit() { try { this.onUpdate(this.snapshot); } catch (err) { console.error(err); } }

  get playbackBlocked() {
    return Boolean(this.song) && !isPlaybackAllowed(this.routingMode);
  }

  get snapshot() {
    return {
      connected: this.connected,
      connecting: this.connecting,
      song: this.song,
      channels: this.channels.map((c) => ({ ...c })),
      loadedSongId: this.loadedSongId,
      routingMode: this.routingMode,
      routingLabel: routingModeLabel(this.routingMode),
      routingNote: routingNote(this.routingMode),
      playbackBlocked: this.playbackBlocked,
      latencyOffsetMs: this.latencyOffsetMs,
      syncStatus: this.syncStatus,
      manualNote: MANUAL_SYNC_NOTE,
      note: this.note,
      backstageNote: this.backstageNote,
      error: this.error,
      loading: this.loading
    };
  }

  async connect() {
    if (this._closed) return false;
    if (!this.client) {
      this.connected = false;
      this.syncStatus = 'ConnectionLost';
      this.error = 'Backstage session not found. Start Backstage with the loopback Ghost Performer API.';
      this._emit();
      return false;
    }
    this.connecting = true;
    this.error = '';
    this._emit();
    try {
      const state = await this.client.getState();
      this.connected = true;
      await this._applyState(state);
      this._startEvents();
      this._startReporting();
    } catch (err) {
      this.connected = false;
      this.syncStatus = 'ConnectionLost';
      this.error = err?.message || String(err);
    } finally {
      this.connecting = false;
      this._emit();
    }
    return this.connected;
  }

  _startEvents() {
    if (this._eventsAbort || !this.client?.readEvents) return;
    this._eventsAbort = new AbortController();
    const signal = this._eventsAbort.signal;
    this.client.readEvents((event) => {
      let data = null;
      try { data = event?.data ? JSON.parse(event.data) : null; } catch (_) { data = null; }
      if (!data) return;
      if (event.type === 'performance' || (data.syncStatus && data.routingMode)) {
        this.connected = true;
        this._applyPerformance(data).catch((err) => { this.error = err?.message || String(err); this._emit(); });
      } else if (data.protocol && data.performance !== undefined) {
        this._applyState(data).catch((err) => { this.error = err?.message || String(err); this._emit(); });
      } else {
        // Any other ghost/v1 event shows that the connection is alive.
        if (!this.connected) { this.connected = true; this._emit(); }
      }
    }, {
      signal,
      onError: (err) => {
        if (signal.aborted) return;
        this.connected = false;
        this.syncStatus = 'ConnectionLost';
        this.error = err?.message || 'Backstage connection lost.';
        this._emit();
      }
    }).catch((err) => {
      if (!signal.aborted) {
        this.connected = false;
        this.error = err?.message || String(err);
        this._emit();
      }
    });
  }

  _startReporting() {
    if (this._reportTimer) return;
    this._reportTimer = this.setIntervalImpl(() => { this.reportNow().catch(() => {}); }, this.reportIntervalMs);
    this.reportNow().catch(() => {});
  }

  async _applyState(state) {
    const perf = state?.performance || null;
    if (perf) await this._applyPerformance(perf);
    else this._emit();
  }

  async _applyPerformance(perf) {
    if (!perf || typeof perf !== 'object') return;
    this.routingMode = normalizeRoutingMode(perf.routingMode || this.routingMode);
    if (perf.syncStatus) this.syncStatus = String(perf.syncStatus);
    this.backstageNote = perf.note || '';
    await this._setPreparedSong(perf.song || null);
    this._applyGuard();
    this._emit();
  }

  _applyGuard() {
    const blocked = this.playbackBlocked;
    if (!this.song) {
      try { this.engine?.setRoutingGuard?.(false); } catch (_) { /* ignore */ }
      return;
    }
    try { this.engine?.setRoutingGuard?.(blocked); } catch (_) { /* ignore */ }
    if (blocked) {
      try { this.engine?.pause?.(); } catch (_) { /* ignore */ }
    }
  }

  async _setPreparedSong(song) {
    if (sameSong(song, this.song) && (this.loading || this.loadedSongId === (song?.songId || null))) return;
    const seq = ++this._loadSeq;
    if (!song || !Array.isArray(song.stems) || !song.stems.length) {
      this.song = null;
      this.channels = [];
      this.loadedSongId = null;
      this.loading = false;
      this.error = '';
      this._applyGuard();
      try { this.unloadSong?.(); } catch (_) { /* ignore */ }
      return;
    }
    this.song = song;
    this.channels = buildChannels(song);
    this.loadedSongId = null;
    this.loading = true;
    this.error = '';
    this._emit();
    try {
      const buffers = {};
      if (!this.client?.downloadPerformanceStem) throw new Error('The Ghost API client cannot download stem audio.');
      if (!this.decodeStem) throw new Error('Audio decoding is not available.');
      for (const channel of this.channels) {
        const bytes = await this.client.downloadPerformanceStem(song.songId, channel.id);
        if (seq !== this._loadSeq) return; // a newer selection replaced this one
        buffers[channel.key] = await this.decodeStem(bytes, channel.mimeType);
      }
      if (seq !== this._loadSeq) return;
      if (this.loadSong) await this.loadSong(this.channels.map((c) => ({ ...c })), buffers, {
        songId: song.songId,
        title: song.title || 'Clone Hero chart',
        artist: song.artist || '',
        isCombinedMix: this.channels.length === 1 && Boolean(this.channels[0].isCombinedMix)
      });
      if (seq !== this._loadSeq) return;
      this.loadedSongId = song.songId;
      this.loading = false;
      if (this.syncStatus === 'WaitingForSong') this.syncStatus = 'Ready';
      this._applyGuard();
    } catch (err) {
      if (seq !== this._loadSeq) return;
      this.loading = false;
      this.loadedSongId = null;
      this.error = `Could not load the prepared song: ${err?.message || err}`;
      try { this.unloadSong?.(); } catch (_) { /* ignore */ }
    }
    this._emit();
  }

  async setRoutingMode(mode) {
    const next = normalizeRoutingMode(mode);
    const previous = this.routingMode;
    this.routingMode = next;
    this._applyGuard();
    this._emit();
    if (!this.client?.setPerformanceRoutingMode) return this.snapshot;
    try {
      const state = await this.client.setPerformanceRoutingMode(next);
      if (state && typeof state === 'object') {
        this.routingMode = normalizeRoutingMode(state.routingMode || next);
        if (state.syncStatus) this.syncStatus = String(state.syncStatus);
        this.backstageNote = state.note || this.backstageNote;
        this.connected = true;
        this._applyGuard();
        this._emit();
      }
    } catch (err) {
      this.routingMode = previous;
      this._applyGuard();
      this.error = `Could not change the routing mode in Backstage: ${err?.message || err}`;
      this._emit();
    }
    return this.snapshot;
  }

  setLatency(ms) {
    this.latencyOffsetMs = clampLatency(ms);
    writeStoredLatency(this.storage, this.latencyOffsetMs);
    this._emit();
    this.reportNow().catch(() => {});
    return this.latencyOffsetMs;
  }

  nudgeLatency(delta) {
    return this.setLatency(nudgeLatency(this.latencyOffsetMs, delta));
  }

  canStart() {
    if (!this.loadedSongId) return { ok: false, reason: 'no-song', message: 'No prepared Clone Hero song is loaded.' };
    if (!isPlaybackAllowed(this.routingMode)) {
      return { ok: false, reason: 'routing', message: routingNote(this.routingMode) };
    }
    return { ok: true, reason: '', message: '' };
  }

  /** Manual sync start: write the latency offset, restart Pocket Remix at 0 and play. */
  async syncStart() {
    const check = this.canStart();
    if (!check.ok) return check;
    try {
      this.engine?.seek?.(0);
      await this.engine?.play?.();
    } catch (err) {
      return { ok: false, reason: 'playback', message: err?.message || String(err) };
    }
    this.reportNow().catch(() => {});
    return { ok: true, reason: '', message: 'Manual sync start sent to Pocket Remix.' };
  }

  pause() {
    try { this.engine?.pause?.(); } catch (_) { /* ignore */ }
    this.reportNow().catch(() => {});
  }

  async reportNow() {
    if (!this.client?.reportPerformanceTransport) return null;
    const transport = this.getTransport() || {};
    const payload = buildTransportReport({
      connected: this.connected,
      songId: this.song?.songId || transport.songId || null,
      isPlaying: transport.isPlaying,
      ended: transport.ended,
      positionMs: transport.positionMs,
      durationMs: transport.durationMs,
      latencyOffsetMs: this.latencyOffsetMs
    });
    try {
      const state = await this.client.reportPerformanceTransport(payload);
      if (state && typeof state === 'object') {
        if (state.syncStatus) this.syncStatus = String(state.syncStatus);
        this.backstageNote = state.note || this.backstageNote;
      }
      return state;
    } catch (err) {
      this.backstageNote = `Transport report failed: ${err?.message || err}`;
      return null;
    }
  }

  disconnect() {
    this._closed = true;
    this._loadSeq++;
    if (this._eventsAbort) { try { this._eventsAbort.abort(); } catch (_) { /* ignore */ } this._eventsAbort = null; }
    if (this._reportTimer) { try { this.clearIntervalImpl(this._reportTimer); } catch (_) { /* ignore */ } this._reportTimer = null; }
    this.connected = false;
    this.song = null;
    this.channels = [];
    this.loadedSongId = null;
    this.loading = false;
    try { this.engine?.setRoutingGuard?.(false); } catch (_) { /* ignore */ }
    this._emit();
  }

  dispose() { this.disconnect(); }
}
