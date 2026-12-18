import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCacheHash, hashesMatch, trackMatchesCacheRef, findCacheReferences,
  hasCacheReferences, describeCacheReferences, combineCacheEntries, cacheTargetFromRow
} from '../../js/cache-utils.js';

const HASH_A = 'a'.repeat(64);
const PREFIX_A = HASH_A.slice(0, 20);

test('hash normalisation and matching accept full hashes and 20-char server prefixes', () => {
  assert.equal(normalizeCacheHash('  ABC123 '), 'abc123');
  assert.equal(normalizeCacheHash(null), '');
  assert.equal(hashesMatch(HASH_A, HASH_A.toUpperCase()), true);
  assert.equal(hashesMatch(HASH_A, PREFIX_A), true);
  assert.equal(hashesMatch(PREFIX_A, HASH_A), true);
  assert.equal(hashesMatch('abc', 'abc'), true);
  assert.equal(hashesMatch('abc', 'abcdef'), false, 'short prefixes only match exactly');
  assert.equal(hashesMatch('abcdefgh', 'abcdefgh1234'), true, '8-char prefixes are accepted');
  assert.equal(hashesMatch('', HASH_A), false);
  assert.equal(hashesMatch(HASH_A, 'b'.repeat(20)), false);
});

test('saved sessions, project songs and the current track reference cache entries by id, hash and path', () => {
  const target = { offlineId: 'local:1', hash: HASH_A, serverPath: 'Music/song.mp3' };
  assert.equal(trackMatchesCacheRef(target, { offlineId: 'local:1' }), true);
  assert.equal(trackMatchesCacheRef(target, { stemCache: { offlineId: 'local:1' } }), true);
  assert.equal(trackMatchesCacheRef(target, { stemCache: { hash: PREFIX_A } }), true);
  assert.equal(trackMatchesCacheRef(target, { stemCache: { serverPath: 'Music/song.mp3' } }), true);
  assert.equal(trackMatchesCacheRef(target, { hash: 'b'.repeat(64) }), false);
  assert.equal(trackMatchesCacheRef(target, null), false);
  assert.equal(trackMatchesCacheRef(null, { offlineId: 'local:1' }), false);

  const refs = findCacheReferences(target, {
    sessions: [
      { name: 'Club edit', track: { offlineId: 'local:1' } },
      { name: 'Unrelated', track: { hash: 'c'.repeat(64) } },
      { name: 'Neural take', track: { stemCache: { hash: PREFIX_A } } }
    ],
    projectSongs: [
      { name: 'Song A', track: { offlineId: 'local:1' } },
      { name: 'Other song', track: { serverPath: 'Music/other.mp3' } }
    ],
    currentTrack: { stemCache: { serverPath: 'Music/song.mp3' } }
  });
  assert.deepEqual(refs, { sessions: ['Club edit', 'Neural take'], projectSongs: ['Song A'], currentTrack: true });
  assert.equal(hasCacheReferences(refs), true);
  const warning = describeCacheReferences(refs);
  assert.match(warning, /saved sessions “Club edit”, “Neural take”/);
  assert.match(warning, /project song “Song A”/);
  assert.match(warning, /currently loaded track/);
  assert.equal(describeCacheReferences({ sessions: [], projectSongs: [], currentTrack: false }), '');
  assert.equal(describeCacheReferences(null), '');
  assert.equal(hasCacheReferences(null), false);

  const many = findCacheReferences(target, {
    sessions: Array.from({ length: 5 }, (_, i) => ({ name: `S${i + 1}`, track: { offlineId: 'local:1' } })),
    projectSongs: [{ name: 'Only song', track: { offlineId: 'local:1' } }],
    currentTrack: null
  });
  assert.match(describeCacheReferences(many), /\+2 more/);
  assert.match(describeCacheReferences(many), /project song “Only song”/);
});

test('cache rows merge offline audio with every matching server cache by content hash', () => {
  const offline = [
    { id: 'local:a:1000', name: 'Shared Song', size: 1000, hash: HASH_A, sourceType: 'ai' },
    { id: 'local:b:2000', name: 'Offline Only', size: 2000, hash: 'b'.repeat(64), sourceType: 'instant' }
  ];
  const server = [
    { id: 'srv-1', name: 'Shared Song', hash: HASH_A, hashPrefix: PREFIX_A, cacheBytes: 400 },
    { id: 'srv-2', name: 'Shared Song duplicate', hash: PREFIX_A.toUpperCase(), hashPrefix: PREFIX_A, cacheBytes: 600 },
    { id: 'srv-3', name: 'Server Only', hash: 'd'.repeat(64), hashPrefix: 'd'.repeat(20), cacheBytes: 900, libraryPath: 'Music/server.mp3' }
  ];
  const offlineSnapshot = JSON.stringify(offline);
  const serverSnapshot = JSON.stringify(server);
  const rows = combineCacheEntries(offline, server);
  assert.equal(JSON.stringify(offline), offlineSnapshot, 'offline input was mutated');
  assert.equal(JSON.stringify(server), serverSnapshot, 'server input was mutated');
  assert.equal(rows.length, 3);

  const shared = rows.find((row) => row.title === 'Shared Song');
  assert.equal(shared.key, 'offline:local:a:1000');
  assert.equal(shared.offline, offline[0]);
  assert.deepEqual(shared.serverEntries.map((entry) => entry.id), ['srv-1', 'srv-2']);
  assert.equal(shared.offlineBytes, 1000);
  assert.equal(shared.serverBytes, 1000);
  assert.equal(shared.totalBytes, 2000);
  assert.equal(shared.hash, HASH_A);
  assert.equal(shared.hashPrefix, PREFIX_A);
  assert.equal(shared.sourceType, 'ai');
  assert.deepEqual(cacheTargetFromRow(shared), {
    offlineId: 'local:a:1000', hash: HASH_A, serverPath: '', name: 'Shared Song'
  });

  const offlineOnly = rows.find((row) => row.title === 'Offline Only');
  assert.equal(offlineOnly.offline, offline[1]);
  assert.equal(offlineOnly.serverEntries.length, 0);
  assert.equal(offlineOnly.offlineBytes, 2000);
  assert.equal(offlineOnly.totalBytes, 2000);

  const serverOnly = rows.find((row) => row.title === 'Server Only');
  assert.equal(serverOnly.key, 'server:srv-3');
  assert.equal(serverOnly.offline, null);
  assert.equal(serverOnly.offlineBytes, 0);
  assert.equal(serverOnly.serverBytes, 900);
  assert.equal(serverOnly.totalBytes, 900);
  assert.equal(serverOnly.hash, 'd'.repeat(64));
  assert.equal(serverOnly.hashPrefix, 'd'.repeat(20));
  assert.deepEqual(cacheTargetFromRow(serverOnly), {
    offlineId: '', hash: 'd'.repeat(64), serverPath: 'Music/server.mp3', name: 'Server Only'
  });

  assert.deepEqual(rows.map((row) => row.title), ['Offline Only', 'Server Only', 'Shared Song']);
  assert.deepEqual(combineCacheEntries(null, null), []);
  assert.deepEqual(combineCacheEntries([], [{ name: 'Missing id' }]), []);
  assert.deepEqual(combineCacheEntries([{ id: 'local:empty', name: 'No hash' }], [{ id: 'srv-x', name: 'No hash', cacheBytes: 5 }])
    .map((row) => row.key), ['offline:local:empty', 'server:srv-x']);
});
