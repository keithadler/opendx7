// OpenDX7 — FM Synthesizer (MIT License)
// Offline support. Network first, so a deploy is never hidden behind a stale
// cache; the cached copy only answers when the network does not.
const CACHE = 'opendx7';
const FILES = [
  './', 'css/style.css', 'icon.svg', 'favicon.ico', 'manifest.webmanifest',
  ...['main', 'audio', 'algo-display', 'canvas-fit', 'chord-detect', 'dx7-patch', 'dx7-processor', 'env-display',
    'generate', 'keyboard', 'lcd', 'midi-player', 'param', 'recorder-processor', 'share'].map((f) => `js/${f}.js`),
  ...['bach-prelude-c', 'entertainer', 'gymnopedie1', 'maple-leaf-rag', 'prelude-a-major', 'prelude-e-minor',
    'raindrop-prelude', 'solace'].map((f) => `midi/${f}.mid`),
];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
