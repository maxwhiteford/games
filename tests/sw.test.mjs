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

test('versions are set', () => {
  for (const [id, g] of Object.entries(GAMES)) assert.match(g.version, /^\d{4}-\d\d-\d\d-\d\d$/, id);
});
