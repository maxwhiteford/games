// Checks the site's service worker (sw.js): every file each game needs is in
// its list, so it works offline, and every listed file exists.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import vm from 'node:vm';

const ROOT = new URL('..', import.meta.url).pathname;

// Run sw.js with stand-ins for the worker's globals, and read its GAMES table.
function loadGames() {
  const code = readFileSync(join(ROOT, 'sw.js'), 'utf8') + '\n;globalThis.__GAMES = GAMES;';
  const sandbox = { self: { location: 'https://example.com/sw.js', addEventListener() {} }, URL };
  vm.runInNewContext(code, sandbox);
  return sandbox.__GAMES;
}

// Files that are never needed in the browser.
const NOT_SERVED = [
  /(^|\/)(README\.md|package(-lock)?\.json|sw\.js|_headers|\.assetsignore|\.gitignore|wrangler\.toml|worker\.js)$/,
  /(^|\/)(tests|tools|node_modules|\.git|\.wrangler)\//,
  /^chess\/(server|migrations)\//,
  /^backgammon\/server\//,
  /^words\/server\//,
  /^account\/server\//,
  /^scripts\//,
  /LICENSE|OFL-.*\.txt$|COPYRIGHT-.*\.txt$/,
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(ROOT, path);
    if (statSync(path).isDirectory()) {
      if (!NOT_SERVED.some((re) => re.test(rel + '/'))) walk(path, out);
    } else if (!NOT_SERVED.some((re) => re.test(rel))) out.push(rel);
  }
  return out;
}

const GAMES = loadGames();
const folders = Object.values(GAMES).map((g) => g.folder).filter(Boolean);
const listed = new Map(); // site path -> game
for (const [id, g] of Object.entries(GAMES)) {
  for (const f of g.files) listed.set(g.folder + (f === '' ? 'index.html' : f), id);
}

test('every listed file exists', () => {
  for (const path of listed.keys()) assert.ok(existsSync(join(ROOT, path)), `${path} is listed in sw.js but missing`);
});

test('every file the site serves is listed under its own game', () => {
  for (const path of walk(ROOT)) {
    const folder = folders.filter((f) => path.startsWith(f)).sort((a, b) => b.length - a.length)[0] ?? '';
    const owner = Object.keys(GAMES).find((id) => GAMES[id].folder === folder);
    assert.equal(listed.get(path), owner, `${path} should be in the "${owner}" list in sw.js`);
  }
});

test('a download that was cut off is finished next time, and nothing is fetched twice', async () => {
  const stores = new Map();
  const on = {};
  let fetched = [], offline = false;
  class Request { constructor(url) { this.url = String(url); } }
  const caches = {
    has: async (n) => stores.has(n),
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
    open: async (n) => {
      if (!stores.has(n)) stores.set(n, new Set());
      const urls = stores.get(n);
      return {
        keys: async () => [...urls].map((u) => new Request(u)),
        addAll: async (reqs) => { if (offline) throw new Error('offline'); for (const r of reqs) { fetched.push(r.url); urls.add(r.url); } },
      };
    },
  };
  const self = { location: 'https://example.com/sw.js', addEventListener: (type, fn) => { on[type] = fn; }, clients: { matchAll: async () => [] }, skipWaiting: async () => {} };
  vm.runInNewContext(readFileSync(join(ROOT, 'sw.js'), 'utf8'), { self, URL, Request, caches });
  const install = () => { let done; fetched = []; on.install({ waitUntil: (p) => { done = p; } }); return done; };

  await install();
  const all = fetched.length;
  assert.equal(all, listed.size);
  await install();
  assert.equal(fetched.length, 0, 'everything is already saved');
  // Stopped just after opening Chess's cache, and with one Sudoku file gone.
  const name = (id) => `site-${id}-${GAMES[id].version}`;
  stores.get(name('chess')).clear();
  stores.get(name('sudoku')).delete('https://example.com/sudoku/js/app.js');
  await install();
  assert.equal(fetched.length, GAMES.chess.files.length + 1);
  // A failed download leaves what was there, and no empty cache.
  stores.delete(name('tug'));
  offline = true;
  await assert.rejects(install());
  assert.ok(!stores.has(name('tug')));
  assert.equal(stores.get(name('chess')).size, GAMES.chess.files.length);
});

test('versions are set', () => {
  for (const [id, g] of Object.entries(GAMES)) assert.match(g.version, /^\d{4}-\d\d-\d\d-\d\d$/, id);
});
