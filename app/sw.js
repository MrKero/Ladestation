// Hält die App-Dateien offline bereit. Bei jeder neuen Version die Nummer erhöhen.
const NAME = 'ladestation-1.5.0';
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/player.js', 'js/mp4.js', 'js/crop.js', 'js/zip.js', 'js/store.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => /^(bildfang|ladestation)-/.test(n) && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /\/(api|media)\//.test(u.pathname)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true, cacheName: NAME }).then((r) => r || fetch(e.request)));
});
