const CACHE_NAME = 'epub-viewer-v1';
const URLs_TO_CACHE = [
  '/',
  '/index.html',
  '/src/renderer/app.js',
  '/src/renderer/bootstrap.js',
  '/src/renderer/style.css',
  '/icons/'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(URLs_TO_CACHE))
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request)
      .then((response) => response || fetch(event.request))
  );
});
