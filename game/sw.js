const CACHE_NAME = 'sky-pilot-pwa-v1';
const APP_ROOT = new URL('./', self.location.href).href;
const SHELL = [
  APP_ROOT,
  new URL('./manifest.webmanifest', self.location.href).href,
  new URL('./icons/icon-180.png', self.location.href).href,
  new URL('./icons/icon-192.png', self.location.href).href,
  new URL('./icons/icon-512.png', self.location.href).href
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('sky-pilot-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        if (request.mode === 'navigate') {
          await cache.put(APP_ROOT, response.clone());
        } else {
          await cache.put(request, response.clone());
        }
      }
      return response;
    } catch {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const offlinePage = await caches.match(APP_ROOT);
        if (offlinePage) return offlinePage;
      }
      return new Response('Sin conexión. Conectate a internet para volver al juego.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
