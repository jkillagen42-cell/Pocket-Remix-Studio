import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

function pngSize(rel) {
  const bytes = fs.readFileSync(path.join(ROOT, rel));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('PWA manifest defines standalone install metadata and real PNG icons', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.name, 'Pocket Remix Studio');
  assert.equal(manifest.short_name, 'Pocket Remix');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  const sizes = new Map();
  for (const icon of manifest.icons || []) {
    assert.ok(exists(icon.src), `missing icon ${icon.src}`);
    assert.match(icon.type, /^image\/png$/);
    const size = pngSize(icon.src);
    sizes.set(icon.src, size);
    assert.equal(`${size.width}x${size.height}`, icon.sizes, `${icon.src} PNG size mismatch`);
    assert.match(icon.purpose || '', /any|maskable/, `${icon.src} has no purpose`);
  }
  assert.deepEqual(sizes.get('icons/icon-192.png'), { width: 192, height: 192 });
  assert.deepEqual(sizes.get('icons/icon-512.png'), { width: 512, height: 512 });
  assert.deepEqual(sizes.get('icons/apple-touch-icon.png'), { width: 180, height: 180 });

  const html = read('index.html');
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="\.\/icons\/apple-touch-icon\.png">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="Pocket Remix">/);
  assert.match(html, /<meta name="theme-color" content="#07090d">/);
  assert.match(read('js/app.js'), /navigator\.serviceWorker\.register\('\.\/sw\.js'\)/);
});

test('service worker caches every app module, page, style and icon for offline use', () => {
  const sw = read('sw.js');
  assert.match(sw, /const CACHE = 'pocket-remix-v\d+';/);
  const match = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(match, 'APP_SHELL not found');
  const shell = Array.from(match[1].matchAll(/'([^']+)'/g), (item) => item[1]);
  assert.ok(shell.length >= 25, `APP_SHELL looks too small: ${shell.length}`);
  assert.ok(shell.includes('./'), 'APP_SHELL must cache the scope root');
  for (const entry of shell) {
    if (entry === './') continue;
    assert.ok(exists(entry.replace(/^\.\//, '')), `APP_SHELL entry missing: ${entry}`);
  }
  const required = [
    './index.html', './manifest.webmanifest', './css/app.css', './js/app.js',
    './js/audio-engine.js', './js/effects-rack.js', './js/bitcrusher-worklet.js',
    './js/pitch-shifter-worklet.js', './js/cache-utils.js', './js/ios-bridge.js',
    './js/desktop-bridge.js', './icons/icon-192.png', './icons/icon-512.png',
    './icons/apple-touch-icon.png'
  ];
  for (const entry of required) assert.ok(shell.includes(entry), `APP_SHELL is missing ${entry}`);

  // Walk the ES module graph from app.js and require every imported file to be cached.
  const seen = new Set();
  const queue = ['./js/app.js'];
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    assert.ok(shell.includes(`./${rel}`), `offline app shell is missing module ${rel}`);
    const source = read(rel);
    const patterns = [
      /from\s+['"](\.[^'"]+)['"]/g,
      /import\s+['"](\.[^'"]+)['"]/g,
      /import\(\s*['"](\.[^'"]+)['"]\s*\)/g
    ];
    for (const pattern of patterns) {
      for (const item of source.matchAll(pattern)) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), item[1]));
        queue.push(target);
      }
    }
  }
  assert.ok(seen.has('js/audio-engine.js') && seen.has('js/midi-engine.js') && seen.has('js/ios-bridge.js'),
    'module walk did not reach core modules');

  assert.match(sw, /addEventListener\('install'/);
  assert.match(sw, /cache\.addAll\(APP_SHELL\)/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /caches\.keys\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /addEventListener\('fetch'/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /\.catch\(\(\) => caches\.match\(request\)\)/);
});
