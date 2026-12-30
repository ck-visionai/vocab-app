/* Copy only the static app files to dist/ for Cloudflare Pages.
   Local-only files (server.mjs, package.json, README, scripts) are left out. */
import { cp, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const FILES = ['index.html', '404.html', 'styles.css', 'app.js', 'favicon.svg', '_headers', 'manifest.webmanifest', 'sw.js'];
const DIRS = ['vendor', 'icons'];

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

console.log(`Built dist/ with ${FILES.length} files and ${DIRS.length + 1} folder(s) (vendor/, icons/, data/).`);
