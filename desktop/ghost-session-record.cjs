'use strict';

/**
 * Normalizes Backstage's published ghost/v1 session record.
 * Backstage 0.1.3+ writes camelCase keys (protocol, baseUrl, tokenFile).
 * Earlier Backstage builds wrote PascalCase keys (Protocol, BaseUrl, TokenFile).
 * Both layouts are accepted here; the loopback check and token read stay in main.js.
 */
function normalizeGhostSessionRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const protocol = record.protocol ?? record.Protocol ?? '';
  const baseUrl = record.baseUrl ?? record.BaseUrl ?? '';
  const tokenFile = record.tokenFile ?? record.TokenFile ?? '';
  if (String(protocol) !== 'ghost/v1') return null;
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return null;
  if (typeof tokenFile !== 'string' || !tokenFile.trim()) return null;
  return { protocol: 'ghost/v1', baseUrl: baseUrl.trim(), tokenFile: tokenFile.trim() };
}

module.exports = { normalizeGhostSessionRecord };
