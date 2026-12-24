// Tarayıcı modu service worker (Electron'da kayıt yapılmaz; bkz. service-worker.js).
// Cache-first: çekirdek dosyalar önbellekten, diğerleri ağdan; sürüm değişince
// eski cache'ler activate'te silinir (cache versiyonlama).
const CACHE_NAME = 'epub-viewer-v2';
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
      .then(() => self.skipWaiting())
  );
});

// Sürüüm değişince eski adlı cache'leri temizle ve hemen denetimi al.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request)
      .then((response) => response || fetch(event.request))
  );
});
