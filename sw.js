// Offline support for the whole site: one service worker for every game.
//
// Opening any page installs this worker, which saves every game. They all
// then open instantly and work with no connection (apart from the online
// features of Chess, Backgammon and Word Tiles: ratings and games with friends).
//
// Each game has its own list of files and its own VERSION, and is saved in a
// cache of its own. When you change a file, bump that game's VERSION here
// (and add any new file to its list). Only that game is downloaded again.
// `npm test` checks that every file a game needs is listed.

const GAMES = {
  // The home page. Its folder is the site root.
  hub: {
    folder: '',
    version: '2026-12-29-01',
    files: [
      '', 'hub.css', 'hub.js', 'manifest.webmanifest',
      'icons/favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
      'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
    ],
  },
  // Used by every game: the ages 10+ style kit, and the code that starts
  // this worker. A change here is an update to every game.
  shared: {
    folder: 'shared/',
    version: '2026-12-29-01',
    files: ['ui.css', 'ui.js', 'offline.js', 'awake.js', 'fonts/nunito-latin-wght-normal.woff2'],
  },
  // The household: who is playing, and signing in. Every game uses
  // household.js, so a change here is an update to every game too.
  account: {
    folder: 'account/',
    version: '2026-12-29-01',
    files: ['', 'account.css', 'app.js', 'household.js', 'ui.js', 'sync.js', 'sync-rules.js', 'pictures.js', 'drawings.js', 'results.js', 'tabs.js'],
  },
  sudoku: {
    folder: 'sudoku/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/game.js', 'js/grid.js', 'js/logic.js', 'js/puzzles.js', 'js/transform.js',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  nonogram: {
    folder: 'nonogram/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/game.js', 'js/puzzles.js', 'js/solver.js',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  chess: {
    folder: 'chess/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/ai-worker.js', 'js/shared/engine.js', 'js/shared/names.js',
      'js/shared/rating.js', 'js/vendor/chess.js',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  backgammon: {
    folder: 'backgammon/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/engine.js', 'js/ai.js', 'js/ai-worker.js', 'js/board.js', 'js/guide.js',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  words: {
    folder: 'words/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css', 'words.txt',
      'js/app.js', 'js/engine.js', 'js/ai.js', 'js/ai-worker.js', 'js/board.js', 'js/guide.js',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  hangman: {
    folder: 'hangman/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/art.js', 'js/engine.js', 'js/modes.js', 'js/sound.js', 'js/stats.js',
      'js/store.js', 'js/ui.js', 'js/words.js',
      'js/screens/index.js', 'js/screens/home.js', 'js/screens/howto.js', 'js/screens/solo.js',
      'js/screens/friends.js', 'js/screens/pass.js', 'js/screens/game.js', 'js/screens/results.js',
      'js/screens/records.js', 'js/screens/grownups.js', 'js/screens/dialogs.js',
      'fonts/fredoka-latin-600-normal.woff2', 'fonts/fredoka-latin-700-normal.woff2',
      'fonts/nunito-latin-700-normal.woff2', 'fonts/nunito-latin-800-normal.woff2',
      'fonts/nunito-latin-900-normal.woff2',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  tug: {
    folder: 'tug/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/art.js', 'js/engine.js', 'js/sound.js', 'js/store.js', 'js/ui.js',
      'fonts/fredoka-latin-600-normal.woff2', 'fonts/fredoka-latin-700-normal.woff2',
      'fonts/nunito-latin-800-normal.woff2', 'fonts/nunito-latin-900-normal.woff2',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
  drawing: {
    folder: 'drawing/',
    version: '2026-12-29-01',
    files: [
      '', 'css/app.css',
      'js/app.js', 'js/brushes.js', 'js/model.js', 'js/store.js', 'js/ui.js',
      'js/screens/home.js', 'js/screens/draw.js', 'js/screens/sheets.js',
      'fonts/fredoka-latin-600-normal.woff2', 'fonts/fredoka-latin-700-normal.woff2',
      'fonts/nunito-latin-800-normal.woff2', 'fonts/nunito-latin-900-normal.woff2',
      'icons/favicon.svg', 'icons/icon-192.png',
    ],
  },
};

// Signing in, and Chess, Backgammon and Word Tiles talking to their servers
// for ratings and friend games: never cache those.
const BYPASS = ['account/api/', 'chess/api/', 'chess/ws/', 'backgammon/api/', 'backgammon/ws/', 'words/ws/'];

// ---------- Where things are ----------

const ROOT = new URL('./', self.location).pathname; // '/' on the live site
const cacheName = (id) => `site-${id}-${GAMES[id].version}`;
const CURRENT = new Set(Object.keys(GAMES).map(cacheName));

// The game a path belongs to: the one with the longest matching folder.
function gameOf(pathname) {
  const rel = pathname.slice(ROOT.length);
  let best = 'hub';
  for (const [id, g] of Object.entries(GAMES)) {
    if (g.folder && rel.startsWith(g.folder) && g.folder.length > GAMES[best].folder.length) best = id;
  }
  return best;
}

// A page uses its own game's files and the shared ones.
const gamesOfPage = (url) => new Set([gameOf(new URL(url).pathname), 'shared']);

// ---------- Saving ----------

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // Download only the games whose version changed. A cache is only kept
    // once every one of its files has arrived.
    for (const id of Object.keys(GAMES)) {
      const name = cacheName(id);
      const had = await caches.has(name);
      const cache = await caches.open(name);
      // An earlier download may have been cut off (the page closed, the browser
      // stopped), leaving a cache with nothing in it: look, don't assume.
      const base = new URL(GAMES[id].folder, new URL(ROOT, self.location));
      const saved = new Set((await cache.keys()).map((r) => r.url));
      const missing = GAMES[id].files.map((f) => new URL(f, base).href).filter((url) => !saved.has(url));
      if (!missing.length) continue;
      try {
        // Skip the browser's HTTP cache so a new version never saves stale files.
        await cache.addAll(missing.map((url) => new Request(url, { cache: 'reload' })));
      } catch (err) {
        if (!had) await caches.delete(name);
        throw err;
      }
    }
    await skipWaitingIfUnused();
  })());
});

// Switch over at once unless an open page's game has changed. That page
// offers "Update" instead, so its files never change under a game in
// progress. Other pages carry on with identical files.
async function skipWaitingIfUnused() {
  const changed = await changedGames();
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!open.some((c) => [...gamesOfPage(c.url)].some((id) => changed.has(id)))) await self.skipWaiting();
}

// Games this version changes: those that still have an older cache. (Worked
// out from the caches, not remembered, because a waiting worker can be
// stopped and started again at any time.)
async function changedGames() {
  const keys = await caches.keys();
  const changed = new Set();
  for (const id of Object.keys(GAMES)) {
    if (keys.some((k) => k.startsWith(`site-${id}-`) && k !== cacheName(id))) changed.add(id);
  }
  return changed;
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Remove older versions, and the caches of the hub's old worker.
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => (k.startsWith('site-') && !CURRENT.has(k)) || k.startsWith('games-'))
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'SKIP_WAITING') self.skipWaiting();
  // A page asks whether this new version changes it. (If the page that held
  // the update back has since closed, the update goes ahead now.)
  if (msg.type === 'AFFECTS' && event.ports[0]) {
    event.waitUntil((async () => {
      const changed = await changedGames();
      event.ports[0].postMessage([...gamesOfPage(msg.url)].some((id) => changed.has(id)));
      await skipWaitingIfUnused();
    })());
  }
});

// ---------- Answering requests ----------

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
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ROOT)) return;
  const rel = url.pathname.slice(ROOT.length);
  if (BYPASS.some((p) => rel.startsWith(p))) return;

  const id = gameOf(url.pathname);
  const game = GAMES[id];

  if (req.mode === 'navigate') {
    // A game's folder without its slash: send it to the folder, as the server does.
    const bare = Object.values(GAMES).find((g) => g.folder && rel === g.folder.slice(0, -1));
    if (bare) {
      event.respondWith(Response.redirect(new URL(ROOT + bare.folder, url.origin).href, 302));
      return;
    }
    // Every page in a game's folder is that game's one page. The root folder
    // has only the home page, so leave anything else there to the server.
    if (id === 'hub' && rel !== '' && rel !== 'index.html') return;
    event.respondWith((async () => {
      const page = await (await caches.open(cacheName(id))).match(new URL(ROOT + game.folder, url.origin));
      if (page) return unredirected(page);
      return fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const hit = await (await caches.open(cacheName(id))).match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
