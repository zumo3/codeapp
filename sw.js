/* オフライン対応：アプリ本体はキャッシュ優先、OCRライブラリ（CDN）は一度取得したらキャッシュ */
const VERSION = 'v1';
const APP_CACHE = 'kakeibo-app-' + VERSION;
const CDN_CACHE = 'kakeibo-cdn-' + VERSION;
const APP_FILES = [
  './',
  'index.html',
  'css/style.css',
  'js/parser.js',
  'js/db.js',
  'js/ocr.js',
  'js/app.js',
  'manifest.webmanifest',
  'icon.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== APP_CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(
      caches.open(CDN_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  if (url.origin === location.origin) {
    // ネットワーク優先（更新をすぐ反映）、オフライン時はキャッシュ
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(APP_CACHE).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
    );
  }
});
