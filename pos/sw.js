const CACHE = 'pocket-pos-v11';
const SHELL = [
  './',
  './index.html',
  './css/pos.css',
  './js/utils.js',
  './js/db.js',
  './js/receipt.js',
  './vendor/html-to-image.js',
  './js/receipt-image.js',
  './js/export.js',
  './js/app.js',
  './fonts/bitMatrix-A5.ttf',
  './fonts/bitMatrix-A5-bold.ttf',
  './fonts/bitMatrix-A5-wide.ttf',
  './fonts/typeR-05.ttf',
  './icons/favicon-32.png',
  './icons/favicon-64.png',
  './icons/logo-192.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first so deploys show up immediately; cache is the offline fallback.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
