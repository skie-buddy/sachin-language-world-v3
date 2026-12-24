/* Sachin Language World — offline service worker.
   Strategy:
   - App shell (HTML/CSS/JS/icons/manifest): precached, versioned.
   - Same-origin data JSON (data/**): stale-while-revalidate runtime cache,
     so every pack the learner has visited keeps working offline and
     refreshes in the background when online.
   - Navigations: network-first, falling back to the cached shell.
   Bump CACHE_VERSION whenever the shell changes. Learner state is never
   cached here — it lives in localStorage + the IndexedDB mirror. */
'use strict';

const CACHE_VERSION = 'slw-v3-2026-12-24-ix2';
const SHELL_CACHE = CACHE_VERSION + '-shell';
const DATA_CACHE = 'slw-v3-data'; /* stable across shell updates: offline packs survive */
const SHELL = [
  './',
  './index.html',
  './assets/css/app.css',
  './assets/js/app.js',
  './assets/js/v3.js',
  './assets/css/interactive.css',
  './assets/js/interactive.js',
  './favicon.svg',
  './manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k !== SHELL_CACHE && k !== DATA_CACHE && !k.endsWith('-data'))
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; /* never cache cross-origin */

  /* Navigations: fresh shell when online, cached shell when offline. */
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then(c => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  const isData = url.pathname.includes('/data/') && url.pathname.endsWith('.json');
  if (isData) {
    /* Stale-while-revalidate for visited data packs. */
    event.respondWith(
      caches.open(DATA_CACHE).then(async cache => {
        const cached = await caches.match(req, { ignoreSearch: true });
        const network = fetch(req)
          .then(res => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  /* Shell assets + everything else same-origin: cache-first, then network. */
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached =>
      cached || fetch(req).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
    )
  );
});
