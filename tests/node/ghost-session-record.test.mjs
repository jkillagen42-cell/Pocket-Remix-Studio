import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { normalizeGhostSessionRecord } = require('../../desktop/ghost-session-record.cjs');

test('readGhostSession helper accepts camelCase and PascalCase Backstage session records', () => {
  const camel = {
    protocol: 'ghost/v1',
    baseUrl: 'http://127.0.0.1:49553',
    tokenFile: 'C:\\Users\\me\\AppData\\Local\\Backstage\\ghost\\token',
    host: 'PC',
    startedAtUnixMs: 1
  };
  assert.deepEqual(normalizeGhostSessionRecord(camel), {
    protocol: 'ghost/v1',
    baseUrl: 'http://127.0.0.1:49553',
    tokenFile: 'C:\\Users\\me\\AppData\\Local\\Backstage\\ghost\\token'
  });

  const pascal = {
    Protocol: 'ghost/v1',
    BaseUrl: 'http://127.0.0.1:49554',
    TokenFile: 'C:\\Users\\me\\AppData\\Local\\Backstage\\ghost\\token'
  };
  assert.deepEqual(normalizeGhostSessionRecord(pascal), {
    protocol: 'ghost/v1',
    baseUrl: 'http://127.0.0.1:49554',
    tokenFile: 'C:\\Users\\me\\AppData\\Local\\Backstage\\ghost\\token'
  });

  assert.equal(normalizeGhostSessionRecord(null), null);
  assert.equal(normalizeGhostSessionRecord({ protocol: 'other/v1', baseUrl: 'http://127.0.0.1:1', tokenFile: 't' }), null);
  assert.equal(normalizeGhostSessionRecord({ protocol: 'ghost/v1', tokenFile: 't' }), null);
  assert.equal(normalizeGhostSessionRecord({ protocol: 'ghost/v1', baseUrl: 'http://127.0.0.1:1' }), null);
});
