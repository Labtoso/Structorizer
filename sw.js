'use strict';
/* Offline support: the app shell is cached on install; pages are fetched fresh
   when online (cache as fallback), other files are served from the cache and
   refreshed in the background. Bump VERSION whenever a precached file changes. */

const VERSION = 'v29';
const CACHE = `structorizer-${VERSION}`;
const SHELL = [
  './',
  'index.html',
  'clear-old-cookies.js',
  'vendor/fonts/fonts.css',
  'vendor/fonts/inter-latin-wght-normal.woff2',
  'vendor/fonts/jetbrains-mono-latin-wght-normal.woff2',
  'style.css?v=30',
  'themes.css?v=6',
  'themes.js?v=4',
  'i18n.js?v=22',
  'app.js?v=23',
  'codegen.js?v=2',
  'run.js?v=8',
  'samples.js?v=2',
  'analyser.js?v=1',
  'nsd.js?v=1',
  'favicon.svg?v=2',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png?v=2',
  'workspace.js?v=5',
  'select.js?v=1',
  'vendor/html2canvas/html2canvas.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('structorizer-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    // network first, so a new version shows up right away when online
    e.respondWith(
      fetch(req)
        .then((res) => { put(req, res.clone()); return res; })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./'))),
    );
    return;
  }

  // stale-while-revalidate
  e.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req).then((res) => { put(req, res.clone()); return res; });
      if (cached) { e.waitUntil(fresh.catch(() => {})); return cached; }
      return fresh;
    }),
  );
});

function put(req, res) {
  if (res.ok || res.type === 'opaque') caches.open(CACHE).then((c) => c.put(req, res));
}
