import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCacheHash, hashesMatch, trackMatchesCacheRef, findCacheReferences,
  hasCacheReferences, describeCacheReferences, combineCacheEntries, cacheTargetFromRow,
  normalizeSearchQuery, matchesSearchQuery, libraryItemMatchesSearch, cacheRowMatchesSearch,
  cacheRowMatchesFilter, normalizeCacheFilter, sortCacheRowsLargestFirst, CACHE_FILTERS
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

test('library and cache search matches song names, filenames/paths and hash prefixes', () => {
  assert.equal(normalizeSearchQuery('  Shared  '), 'shared');
  assert.equal(normalizeSearchQuery(null), '');
  assert.equal(matchesSearchQuery('', ['anything']), true);
  assert.equal(matchesSearchQuery('shared', ['Shared Song', 'other']), true);
  assert.equal(matchesSearchQuery('shared', null), false);
  assert.equal(matchesSearchQuery('shared', ['Shared Song', null, undefined]), true);

  const offline = { id: 'local:a:10', name: 'Shared Song', hash: HASH_A };
  assert.equal(libraryItemMatchesSearch(offline, ''), true);
  assert.equal(libraryItemMatchesSearch(offline, 'shared'), true);
  assert.equal(libraryItemMatchesSearch(offline, PREFIX_A.slice(4, 14).toUpperCase()), true);
  assert.equal(libraryItemMatchesSearch(offline, 'zzz'), false);
  const serverItem = { name: 'Morning Take', path: 'sub/Morning Take.wav', ext: 'wav' };
  assert.equal(libraryItemMatchesSearch(serverItem, 'morning take.wav'), true);
  assert.equal(libraryItemMatchesSearch(serverItem, 'SUB/'), true);
  assert.equal(libraryItemMatchesSearch(serverItem, 'night'), false);
  assert.equal(libraryItemMatchesSearch(null, ''), true);
  assert.equal(libraryItemMatchesSearch(null, 'x'), false);

  const rows = combineCacheEntries(
    [offline, { id: 'local:b:20', name: 'Offline Only', size: 20, hash: 'b'.repeat(64) }],
    [
      { id: 'srv-1', name: 'Shared Song', hash: HASH_A, hashPrefix: PREFIX_A, cacheBytes: 10, libraryPath: 'Music/shared.mp3' },
      { id: 'srv-2', name: 'Server Only', hash: 'e'.repeat(64), hashPrefix: 'e'.repeat(20), cacheBytes: 5, libraryPath: 'Music/server-only.mp3' }
    ]
  );
  const shared = rows.find((row) => row.title === 'Shared Song');
  assert.equal(cacheRowMatchesSearch(shared, ''), true);
  assert.equal(cacheRowMatchesSearch(shared, 'shared'), true);
  assert.equal(cacheRowMatchesSearch(shared, PREFIX_A.slice(8, 18).toUpperCase()), true);
  assert.equal(cacheRowMatchesSearch(shared, 'music/shared.mp3'), true);
  assert.equal(cacheRowMatchesSearch(shared, 'offline only'), false);
  assert.equal(cacheRowMatchesSearch(shared, 'server'), false, 'internal row keys are not searched');
  assert.equal(cacheRowMatchesSearch(null, ''), true);
  assert.equal(cacheRowMatchesSearch(null, 'x'), false);
});

test('cache filter chips and largest-first sort narrow rows without mutating input', () => {
  assert.deepEqual(CACHE_FILTERS, ['all', 'offline', 'server', 'both', 'referenced']);
  assert.equal(normalizeCacheFilter('Offline'), 'offline');
  assert.equal(normalizeCacheFilter('both'), 'both');
  assert.equal(normalizeCacheFilter('referenced'), 'referenced');
  assert.equal(normalizeCacheFilter('bogus'), 'all');
  assert.equal(normalizeCacheFilter(null), 'all');

  const offline = [
    { id: 'local:a:100', name: 'Both Song', size: 100, hash: HASH_A },
    { id: 'local:b:200', name: 'Offline Song', size: 200, hash: 'b'.repeat(64) }
  ];
  const server = [
    { id: 'srv-1', name: 'Both Song', hash: PREFIX_A, hashPrefix: PREFIX_A, cacheBytes: 50 },
    { id: 'srv-2', name: 'Server Song', hash: 'e'.repeat(64), hashPrefix: 'e'.repeat(20), cacheBytes: 400 }
  ];
  const rows = combineCacheEntries(offline, server);
  const both = rows.find((row) => row.title === 'Both Song');
  const offlineOnly = rows.find((row) => row.title === 'Offline Song');
  const serverOnly = rows.find((row) => row.title === 'Server Song');
  const referenced = { sessions: ['Club edit'], projectSongs: [], currentTrack: false };
  const unreferenced = { sessions: [], projectSongs: [], currentTrack: false };

  assert.equal(cacheRowMatchesFilter(both, 'all', referenced), true);
  assert.equal(cacheRowMatchesFilter(both, 'bad', referenced), true);
  assert.equal(cacheRowMatchesFilter(both, 'offline', referenced), false);
  assert.equal(cacheRowMatchesFilter(offlineOnly, 'offline', referenced), true);
  assert.equal(cacheRowMatchesFilter(serverOnly, 'offline', referenced), false);
  assert.equal(cacheRowMatchesFilter(offlineOnly, 'server', referenced), false);
  assert.equal(cacheRowMatchesFilter(serverOnly, 'server', referenced), true);
  assert.equal(cacheRowMatchesFilter(both, 'both', referenced), true);
  assert.equal(cacheRowMatchesFilter(offlineOnly, 'both', referenced), false);
  assert.equal(cacheRowMatchesFilter(serverOnly, 'both', referenced), false);
  assert.equal(cacheRowMatchesFilter(both, 'referenced', referenced), true);
  assert.equal(cacheRowMatchesFilter(both, 'referenced', unreferenced), false);
  assert.equal(cacheRowMatchesFilter(serverOnly, 'referenced', unreferenced), false);
  assert.equal(cacheRowMatchesFilter(null, 'all', referenced), true);
  assert.equal(cacheRowMatchesFilter(null, 'offline', referenced), false);

  const snapshot = rows.map((row) => row.key);
  const largest = sortCacheRowsLargestFirst(rows);
  assert.deepEqual(rows.map((row) => row.key), snapshot, 'input rows were mutated');
  assert.deepEqual(largest.map((row) => row.title), ['Server Song', 'Offline Song', 'Both Song']);
  assert.equal(largest[0].totalBytes, 400);
  assert.equal(largest[2].totalBytes, 150);

  const tied = sortCacheRowsLargestFirst([
    { key: 'b', title: 'Bravo', totalBytes: 50 },
    { key: 'a', title: 'Alpha', totalBytes: 50 },
    { key: 'c', title: 'Charlie', totalBytes: 90 }
  ]);
  assert.deepEqual(tied.map((row) => row.title), ['Charlie', 'Alpha', 'Bravo']);
  assert.deepEqual(sortCacheRowsLargestFirst(null), []);
});
