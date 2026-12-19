/**
 * Copies only the public PWA files into a staging folder for the standalone
 * public GitHub repository (jkillagen42-cell/pocket-remix-studio-app).
 * Private docs, tests, server, desktop and iOS sources stay out.
 *
 * Used by .github/workflows/publish-public-pwa.yml and by hand:
 *   node scripts/sync-public-pwa.mjs <staging-folder>
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.resolve(process.argv[2] || path.join(ROOT, 'public-pwa'));

export const PUBLIC_FILES = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'css/app.css',
  'js/app.js',
  'js/audio-engine.js',
  'js/beat-detector.js',
  'js/bitcrusher-worklet.js',
  'js/cache-utils.js',
  'js/demo-song.js',
  'js/desktop-bridge.js',
  'js/effects-rack.js',
  'js/ghost-client.js',
  'js/ios-bridge.js',
  'js/library.js',
  'js/live-input.js',
  'js/midi-engine.js',
  'js/midi-profiles.js',
  'js/midi-sampler.js',
  'js/pitch-shifter-worklet.js',
  'js/server-client.js',
  'js/spotify.js',
  'js/stem-separator.js',
  'js/ui-utils.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

const PUBLIC_EXTRAS = {
  'README.md': 'deploy/public-pwa/README.md',
  '.nojekyll': 'deploy/public-pwa/.nojekyll',
  '.github/workflows/pages.yml': 'deploy/public-pwa/pages.yml'
};

function copy(source, destination) {
  if (!fs.existsSync(source)) throw new Error(`Missing public PWA source: ${path.relative(ROOT, source)}`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

if (!fs.existsSync(TARGET)) fs.mkdirSync(TARGET, { recursive: true });

// Generated asset folders are replaced as a whole so removed files do not linger.
for (const folder of ['css', 'js', 'icons']) {
  fs.rmSync(path.join(TARGET, folder), { recursive: true, force: true });
}

for (const relative of PUBLIC_FILES) {
  copy(path.join(ROOT, relative), path.join(TARGET, relative));
}
for (const [destination, source] of Object.entries(PUBLIC_EXTRAS)) {
  copy(path.join(ROOT, source), path.join(TARGET, destination));
}

// Check every local script/style/icon reference in the copied entry files.
const missing = [];
const checkRef = (from, value) => {
  if (!value || /^(?:[a-z]+:)?\/\//i.test(value) || value.startsWith('data:') || value.startsWith('#')) return;
  const clean = value.split(/[?#]/)[0].replace(/^\.\//, '');
  const resolved = path.resolve(path.dirname(path.join(TARGET, from)), clean);
  if (!fs.existsSync(resolved)) missing.push(`${from} → ${value}`);
};
const html = fs.readFileSync(path.join(TARGET, 'index.html'), 'utf8');
for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) checkRef('index.html', match[1]);
const sw = fs.readFileSync(path.join(TARGET, 'sw.js'), 'utf8');
for (const match of sw.matchAll(/'(\.[^']+)'/g)) checkRef('sw.js', match[1]);
if (missing.length) throw new Error(`Public PWA references missing files:\n${missing.join('\n')}`);

console.log(`Synced ${PUBLIC_FILES.length} PWA files and ${Object.keys(PUBLIC_EXTRAS).length} public extras to ${TARGET}.`);
