/* Copy only the static app files to dist/ for Cloudflare Pages.
   Local-only files (server.mjs, package.json, README, scripts) are left out. */
import { cp, rm, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const FILES = ['index.html', '404.html', 'styles.css', 'app.js', 'favicon.svg', '_headers', 'manifest.webmanifest', 'sw.js'];
const DIRS = ['vendor', 'icons', '.well-known'];

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

for (const file of FILES) {
  await cp(path.join(ROOT, file), path.join(DIST, file));
}
for (const dir of DIRS) {
  await cp(path.join(ROOT, dir), path.join(DIST, dir), { recursive: true });
}
// Offline dictionary files: public/data/*.json -> dist/data/*.json (served at /data/).
await cp(path.join(ROOT, 'public', 'data'), path.join(DIST, 'data'), { recursive: true });

// Stamp the service-worker cache version from a hash of the shell
// files AND the dictionary data, so any shell- or data-changing
// deploy gets a fresh cache name with no manual bump (and identical
// builds stay byte-identical).
const hash = createHash('sha256');
for (const f of ['index.html', 'styles.css', 'app.js', 'favicon.svg', 'manifest.webmanifest', 'vendor/t2s-map.js', 'vendor/zh-seg.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']) {
  hash.update(await readFile(path.join(ROOT, f)));
}
const dataFiles = (await readdir(path.join(ROOT, 'public', 'data'))).filter((f) => f.endsWith('.json')).sort();
for (const f of dataFiles) {
  hash.update(f);
  hash.update(await readFile(path.join(ROOT, 'public', 'data', f)));
}
const cacheVersion = 'wordlens-' + hash.digest('hex').slice(0, 12);
const swPath = path.join(DIST, 'sw.js');
const swSource = await readFile(swPath, 'utf8');
await writeFile(swPath, swSource.replace("'wordlens-dev'", `'${cacheVersion}'`));
console.log(`Stamped sw.js CACHE_VERSION ${cacheVersion}.`);

console.log(`Built dist/ with ${FILES.length} files and ${DIRS.length + 1} folder(s).`);
