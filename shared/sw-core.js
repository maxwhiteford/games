// Offline support shared by the ages 10+ games and the hub.
//
// A game's sw.js sets its cache name, version and file list, then loads this:
//
//   const GAME = 'sudoku';
//   const VERSION = '2026-12-21-01';    // bump whenever any listed file changes
//   const FILES = ['./', './js/app.js', '../shared/ui.css', ...];
//   importScripts('../shared/sw-core.js');
//
// Every listed file is saved when the worker installs, then served from that
// copy first, so the game opens instantly and works with no connection.
// Optional globals:
//   const APP_SHELL = false;      do not answer every page in scope with './' (the hub,
//                         whose scope "/" also covers the other games)
//   const BYPASS = (url) => …;    requests that must always go to the network

/* global GAME, VERSION, FILES, APP_SHELL, BYPASS */
// The settings are top-level consts in sw.js, which share this global scope.
const CORE_CACHE = `${GAME}-${VERSION}`;
const CORE_SHELL = typeof APP_SHELL === 'undefined' ? true : APP_SHELL !== false;
const CORE_BYPASS = typeof BYPASS === 'function' ? BYPASS : () => false;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CORE_CACHE);
    // Skip the browser's HTTP cache so a new version never saves stale files.
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Only tidy up this game's own old caches; other games share the site.
    await Promise.all(keys.filter((k) => k.startsWith(`${GAME}-`) && k !== CORE_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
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
  if (url.origin !== self.location.origin || CORE_BYPASS(url)) return;
  const scope = new URL(self.registration.scope);

  if (req.mode === 'navigate') {
    // Pages: every page in a game's folder is the one-page app. The hub only
    // answers for itself and lets other games' pages through.
    const isHome = url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html';
    if (!CORE_SHELL && !isHome) return;
    event.respondWith((async () => {
      const page = await (await caches.open(CORE_CACHE)).match('./');
      if (page) return unredirected(page);
      return fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const hit = await (await caches.open(CORE_CACHE)).match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
