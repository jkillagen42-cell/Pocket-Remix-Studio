/**
 * Pure helpers for stem-cache display and cleanup. No DOM or storage access, so
 * the merge/reference decisions can be unit-tested in Node.
 */
export function normalizeCacheHash(value) {
  return String(value || '').trim().toLowerCase();
}

/** Full SHA-256 hashes match exactly; a server cache prefix (20 hex chars) matches its full hash. */
export function hashesMatch(a, b) {
  const x = normalizeCacheHash(a);
  const y = normalizeCacheHash(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const shorter = x.length <= y.length ? x : y;
  const longer = shorter === x ? y : x;
  return shorter.length >= 8 && longer.startsWith(shorter);
}

function cacheByteCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function trackIdentifiers(track) {
  const cache = track && typeof track.stemCache === 'object' && track.stemCache ? track.stemCache : {};
  return {
    offlineId: String(track?.offlineId || cache.offlineId || ''),
    hash: String(track?.hash || cache.hash || ''),
    serverPath: String(track?.serverPath || cache.serverPath || '')
  };
}

/** Does a saved session/project track reference point at this cache entry? */
export function trackMatchesCacheRef(target, track) {
  if (!target || !track || typeof track !== 'object') return false;
  const ids = trackIdentifiers(track);
  const offlineId = String(target.offlineId || '');
  const hash = String(target.hash || '');
  const serverPath = String(target.serverPath || '');
  if (offlineId && ids.offlineId && offlineId === ids.offlineId) return true;
  if (hash && ids.hash && hashesMatch(hash, ids.hash)) return true;
  if (serverPath && ids.serverPath && serverPath === ids.serverPath) return true;
  return false;
}

/**
 * Find saved sessions, live-project songs and the currently loaded track that
 * reference a cache entry. Project/session data is never modified, so hash links
 * stay intact after cache deletion.
 */
export function findCacheReferences(target, { sessions = [], projectSongs = [], currentTrack = null } = {}) {
  const out = { sessions: [], projectSongs: [], currentTrack: false };
  if (Array.isArray(sessions)) {
    for (const session of sessions) {
      if (session?.track && trackMatchesCacheRef(target, session.track)) {
        out.sessions.push(String(session.name || 'Untitled session'));
      }
    }
  }
  if (Array.isArray(projectSongs)) {
    for (const song of projectSongs) {
      if (song?.track && trackMatchesCacheRef(target, song.track)) {
        out.projectSongs.push(String(song.name || song.track?.name || 'Untitled song'));
      }
    }
  }
  if (currentTrack && trackMatchesCacheRef(target, currentTrack)) out.currentTrack = true;
  return out;
}

export function hasCacheReferences(refs) {
  return Boolean(refs && ((refs.sessions && refs.sessions.length) || (refs.projectSongs && refs.projectSongs.length) || refs.currentTrack));
}

export function describeCacheReferences(refs) {
  if (!hasCacheReferences(refs)) return '';
  const parts = [];
  if (refs.sessions && refs.sessions.length) {
    const shown = refs.sessions.slice(0, 3).map((name) => `“${name}”`).join(', ');
    parts.push(`saved session${refs.sessions.length === 1 ? '' : 's'} ${shown}${refs.sessions.length > 3 ? ` +${refs.sessions.length - 3} more` : ''}`);
  }
  if (refs.projectSongs && refs.projectSongs.length) {
    const shown = refs.projectSongs.slice(0, 3).map((name) => `“${name}”`).join(', ');
    parts.push(`project song${refs.projectSongs.length === 1 ? '' : 's'} ${shown}${refs.projectSongs.length > 3 ? ` +${refs.projectSongs.length - 3} more` : ''}`);
  }
  if (refs.currentTrack) parts.push('the currently loaded track');
  return parts.join(' · ');
}

/**
 * Merge offline audio items and server stem-cache entries into per-song rows.
 * Offline rows absorb every server cache whose content hash matches (including
 * legacy caches that only expose the job-id hash prefix). Unmatched server
 * entries become their own rows. Inputs are never mutated.
 */
export function combineCacheEntries(offlineItems = [], serverEntries = []) {
  const offline = Array.isArray(offlineItems) ? offlineItems.filter((item) => item && item.id) : [];
  const server = Array.isArray(serverEntries) ? serverEntries.filter((entry) => entry && entry.id) : [];
  const serverLeft = new Set(server.map((entry) => entry.id));
  const rows = [];

  for (const item of offline) {
    const row = {
      key: `offline:${item.id}`,
      title: String(item.name || 'Untitled'),
      offline: item,
      serverEntries: [],
      offlineBytes: cacheByteCount(item.size),
      serverBytes: 0,
      totalBytes: 0,
      hash: String(item.hash || ''),
      hashPrefix: String(item.hash || '').slice(0, 20),
      sourceType: item.sourceType || null
    };
    for (const entry of server) {
      if (!serverLeft.has(entry.id)) continue;
      if (hashesMatch(item.hash, entry.hash || entry.hashPrefix)) {
        row.serverEntries.push(entry);
        serverLeft.delete(entry.id);
      }
    }
    row.serverBytes = row.serverEntries.reduce((sum, entry) => sum + cacheByteCount(entry.cacheBytes), 0);
    row.totalBytes = row.offlineBytes + row.serverBytes;
    rows.push(row);
  }

  for (const entry of server) {
    if (!serverLeft.has(entry.id)) continue;
    serverLeft.delete(entry.id);
    const cacheBytes = cacheByteCount(entry.cacheBytes);
    rows.push({
      key: `server:${entry.id}`,
      title: String(entry.name || 'Cached track'),
      offline: null,
      serverEntries: [entry],
      offlineBytes: 0,
      serverBytes: cacheBytes,
      totalBytes: cacheBytes,
      hash: String(entry.hash || entry.hashPrefix || ''),
      hashPrefix: String(entry.hashPrefix || entry.hash || '').slice(0, 20),
      sourceType: entry.sourceType || null
    });
  }

  rows.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.key.localeCompare(b.key));
  return rows;
}

export function cacheTargetFromRow(row) {
  if (!row) return { offlineId: '', hash: '', serverPath: '', name: '' };
  const entry = Array.isArray(row.serverEntries) ? row.serverEntries[0] : null;
  return {
    offlineId: String(row.offline?.id || ''),
    hash: String(row.offline?.hash || entry?.hash || entry?.hashPrefix || row.hash || ''),
    serverPath: String(row.offline?.serverPath || entry?.serverPath || entry?.libraryPath || ''),
    name: String(row.title || row.offline?.name || entry?.name || '')
  };
}
