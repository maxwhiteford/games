// Hangman offline support. Everything the game needs is saved on install,
// then served from the cache first so it works with no connection at all.
// Bump VERSION whenever any file below changes.

const VERSION = '2026-12-24-01';
const CACHE = `hangman-${VERSION}`;

const FILES = [
  './', // the page itself; not './index.html', which hosts like Cloudflare Pages redirect to './'
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/art.js',
  './js/engine.js',
  './js/modes.js',
  './js/sound.js',
  './js/stats.js',
  './js/store.js',
  './js/ui.js',
  './js/words.js',
  './js/screens/index.js',
  './js/screens/home.js',
  './js/screens/howto.js',
  './js/screens/solo.js',
  './js/screens/friends.js',
  './js/screens/pass.js',
  './js/screens/game.js',
  './js/screens/results.js',
  './js/screens/records.js',
  './js/screens/grownups.js',
  './js/screens/dialogs.js',
  './fonts/fredoka-latin-600-normal.woff2',
  './fonts/fredoka-latin-700-normal.woff2',
  './fonts/nunito-latin-700-normal.woff2',
  './fonts/nunito-latin-800-normal.woff2',
  './fonts/nunito-latin-900-normal.woff2',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  '../shared/offline.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Skip the browser's HTTP cache so a new version never saves stale files.
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Only tidy up this game's own old caches; other games share the site.
    await Promise.all(keys.filter((k) => k.startsWith('hangman-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// Browsers refuse a redirected response when opening a page, so give back a
// clean copy if the saved one came through a redirect.
function unredirected(res) {
  if (!res.redirected) return res;
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      // Any page under /hangman/ is the one-page app.
      const page = await cache.match('./');
      return page ? unredirected(page) : fetch(req);
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
