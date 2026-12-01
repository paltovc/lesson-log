/* Install a complete release, including the on-device receipt reader. */
const PREFIX = 'lesson-log:' + self.registration.scope + ':';
const CACHE = PREFIX + 'v5';
const FILES = ['./', 'index.html', 'styles.css', 'access.js', 'db.js', 'logic.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'vendor/ocr/tesseract.min.js', 'vendor/ocr/worker.min.js',
  'vendor/ocr/core/tesseract-core-lstm.wasm.js', 'vendor/ocr/core/tesseract-core-simd-lstm.wasm.js',
  'vendor/ocr/lang/eng.traineddata.gz'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(path =>
    new Request(new URL(path, self.registration.scope), { cache: 'reload' })))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => (k.startsWith(PREFIX) && k !== CACHE) || k === 'lesson-log-v3')
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  if (new URL(request.url).pathname === new URL('access-grants.json', self.registration.scope).pathname) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const match = await cache.match(request, { ignoreSearch: true });
    if (match) return match;
    if (request.mode === 'navigate') return (await cache.match('index.html')) || fetch(request);
    return fetch(request);
  })());
});
