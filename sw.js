/* WordLens service worker — installable, offline-capable PWA.
   App shell is cached on install; dictionary JSON files are cached
   on first use (cache-first), so after the first online lookup per
   language the app works fully offline. The build stamps
   CACHE_VERSION with a hash of the shell files and dictionary
   data (see scripts/build.mjs), so every shell- or data-changing
   deploy gets a fresh cache automatically; stale-while-revalidate
   below also picks up deploys on the next load. Local dev (no
   build) uses the -dev name.
   External services (Tatoeba examples, TTS audio, online dictionary)
   are NOT intercepted: they stay online-only, same-origin only here. */
const CACHE_VERSION = 'wordlens-dev';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/app.js',
  '/styles.css',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/vendor/t2s-map.js',
  '/vendor/zh-seg.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isDataRequest(url) {
  return url.pathname.startsWith('/data/') && url.pathname.endsWith('.json');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page navigations: network-first, fall back to the cached shell so
  // deep links like /?q=regret still open offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/'))),
    );
    return;
  }

  // Dictionary data: cache-first (populated on first use per file).
  if (isDataRequest(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
    return;
  }

  // App shell assets: stale-while-revalidate so deploys land next load.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
