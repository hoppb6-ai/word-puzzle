/* Offline support: app files come from the network when online (so updates show up right away)
   and from the cache when offline. Dictionary lookups are never cached. */
const CACHE = 'word-puzzle-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'data/words.js', 'data/gov.js', 'data/trades.js',
  'data/trivia-history.js', 'data/trivia-geo.js', 'data/trivia-science.js', 'data/trivia-arts.js', 'data/trivia-life.js',
  'manifest.json', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
