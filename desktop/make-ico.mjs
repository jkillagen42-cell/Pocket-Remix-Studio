import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pngToIco from 'png-to-ico';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const source = path.join(root, 'icons', 'icon-512.png');
const outDir = path.join(here, 'build');

await fs.mkdir(outDir, { recursive: true });
const ico = await pngToIco(source);
await fs.writeFile(path.join(outDir, 'icon.ico'), ico);
await fs.copyFile(source, path.join(outDir, 'icon.png'));
try {
  await fs.copyFile(path.join(root, 'icons', 'icon-192.png'), path.join(outDir, 'icon-192.png'));
} catch (_) { /* optional */ }
console.log(`Generated desktop/build/icon.ico (${ico.length} bytes)`);
