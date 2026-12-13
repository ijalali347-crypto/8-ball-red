'use strict';
/* 8 Ball Red service worker — versioned offline cache.
   Bump CACHE_VERSION whenever game files change so phones get the update
   instead of a stale mix of old CSS/JS with new HTML. */
const CACHE_VERSION = 'v10';
const CACHE_NAME = '8ballred-' + CACHE_VERSION;
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=10',
  './game.js?v=10',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('8ballred-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never cache cross-origin requests (e.g. the PeerJS CDN): online play
  // must always get a fresh copy and must not break if the CDN changes.
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: false }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => {
        // Offline navigation fallback to the cached game page.
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
