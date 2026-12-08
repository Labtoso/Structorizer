'use strict';
// pages network first, everything else stale-while-revalidate.
// bump VERSION when a precached file changes

const VERSION = 'v32';
const CACHE = `structorizer-${VERSION}`;
const SHELL = [
  './',
  'index.html',
  'clear-old-cookies.js',
  'style.css?v=33',
  'themes.css?v=8',
  'themes.js?v=6',
  'i18n.js?v=24',
  'app.js?v=26',
  'codegen.js?v=2',
  'run.js?v=8',
  'samples.js?v=2',
  'analyser.js?v=1',
  'nsd.js?v=2',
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
    // network first so updates show up right away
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
