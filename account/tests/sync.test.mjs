// The sync engine, with two devices (two localStorages) and a stand-in for
// the server that keeps the same rules as server/data.js.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function fakeStorage() {
  const m = new Map();
  const s = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, map: m };
  return new Proxy(s, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined) });
}

// The server: versions and one counter, as in server/data.js.
let rows, seq, posts, meReply;
function server(url, opts = {}) {
  const u = new URL(url, 'http://x');
  const json = (data) => Promise.resolve({ ok: true, status: 200, json: async () => data });
  if (u.pathname.endsWith('/me')) return meReply ? json(meReply) : Promise.reject(new Error('offline'));
  if (!u.pathname.endsWith('/data')) return json({});
  if ((opts.method || 'GET') === 'GET') {
    const since = Number(u.searchParams.get('since')) || 0;
    const items = [...rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
    return json({ items, cursor: items.length ? items[items.length - 1].seq : since, more: false });
  }
  const { items } = JSON.parse(opts.body);
  posts.push(items);
  const results = items.map((it) => {
    const k = `${it.player}|${it.game}|${it.key}`;
    const cur = rows.get(k);
    if ((cur?.version || 0) !== it.version) return { conflict: true, ...(cur || { ...it, value: null, version: 0 }) };
    const row = { player: it.player, game: it.game, key: it.key, value: it.value, version: it.version + 1, seq: ++seq, updated: Date.now() };
    rows.set(k, row);
    return { ok: true, version: row.version };
  });
  return json({ results });
}

const PLAYER = 'player-one-0001';
const HOUSEHOLD = JSON.stringify({ id: 'h1', username: 'Smiths', signedIn: true, users: [{ id: PLAYER, name: 'Ann' }], current: PLAYER });
let n = 0;
let reloads;

// A device: its own storage, and its own copy of sync.js (household.js is
// shared, but both devices are signed in to the same household anyway).
async function device() {
  const storage = fakeStorage();
  storage.setItem('site.v1.household', HOUSEHOLD);
  const sync = await import(`../sync.js?d=${++n}`);
  const on = async (fn) => { globalThis.localStorage = storage; return fn(); };
  return {
    storage, sync,
    set: (game, key, v) => storage.setItem(`u.${PLAYER}.${game}.${key}`, JSON.stringify(v)),
    get: (game, key) => JSON.parse(storage.getItem(`u.${PLAYER}.${game}.${key}`)),
    run: () => on(() => sync.sync()),
    on,
  };
}

beforeEach(() => {
  rows = new Map(); seq = 0; posts = []; reloads = 0; meReply = null;
  globalThis.fetch = server;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  globalThis.location = { reload: () => { reloads++; } };
  globalThis.document = { hidden: false, addEventListener() {} };
  globalThis.window = { addEventListener() {} };
});

test('what one device saves reaches the other', async () => {
  const a = await device();
  const b = await device();
  a.set('sudoku.v1', 'settings', { autoNotes: false });
  a.set('sudoku.v1', 'current', { level: 'easy', values: [1] });
  a.set('chess.v1', 'pending', [{ gameId: 'x' }]); // stays on the device
  await a.run();
  assert.equal(rows.size, 2);
  await b.run();
  assert.deepEqual(b.get('sudoku.v1', 'settings'), { autoNotes: false });
  assert.deepEqual(b.get('sudoku.v1', 'current'), { level: 'easy', values: [1] });
  assert.equal(b.get('chess.v1', 'pending'), null);

  // A finished game (deleted) is deleted on the other device too.
  a.storage.removeItem(`u.${PLAYER}.sudoku.v1.current`);
  await a.run();
  await b.run();
  assert.equal(b.get('sudoku.v1', 'current'), null);
});

test('stats from two devices played out of step add up', async () => {
  const a = await device();
  const b = await device();
  a.set('words.v1', 'stats', { 1: { won: 1, lost: 0, best: 100 } });
  await a.run();
  await b.run();
  // Both play while out of step.
  a.set('words.v1', 'stats', { 1: { won: 3, lost: 0, best: 150 } });
  b.set('words.v1', 'stats', { 1: { won: 1, lost: 2, best: 120 } });
  await a.run();
  await b.run();
  await a.run();
  const want = { 1: { won: 3, lost: 2, best: 150 } };
  assert.deepEqual(b.get('words.v1', 'stats'), want);
  assert.deepEqual(a.get('words.v1', 'stats'), want);
});

test('two different games in progress: the person is asked, and their choice is kept everywhere', async () => {
  const a = await device();
  const b = await device();
  a.set('chess.v1', 'ai', { pgn: '1. e4' });
  await a.run();
  await b.run();
  a.set('chess.v1', 'ai', { pgn: '1. e4 e5 2. Nf3' });
  b.set('chess.v1', 'ai', { pgn: '1. e4 c5' });
  await a.run();
  const asked = [];
  b.sync.setConflictResolver(async (c) => { asked.push(c); return 'remote'; });
  await b.run();
  assert.equal(asked.length, 1);
  assert.equal(asked[0].name, 'Chess');
  assert.deepEqual(b.get('chess.v1', 'ai'), { pgn: '1. e4 e5 2. Nf3' });

  // Keeping this device's instead sends it to the other device.
  a.set('chess.v1', 'ai', { pgn: 'A' });
  b.set('chess.v1', 'ai', { pgn: 'B' });
  await a.run();
  b.sync.setConflictResolver(async () => 'local');
  await b.run();
  await a.run();
  assert.deepEqual(a.get('chess.v1', 'ai'), { pgn: 'B' });
});

test('a clash on a page that can’t ask is left for one that can, with both games safe', async () => {
  const a = await device();
  const b = await device();
  a.set('hangman.v1', 'current', { n: 0 });
  await a.run();
  await b.run();
  a.set('hangman.v1', 'current', { n: 'A' });
  b.set('hangman.v1', 'current', { n: 'B' });
  b.set('hangman.v1', 'settings', { sounds: false }); // still sent
  await a.run();
  const stored = () => JSON.parse(rows.get(`${PLAYER}|hangman.v1|current`).value);
  posts = [];
  await b.run();
  assert.equal(posts.length, 1, 'sent once, not over and over');
  await b.run();
  assert.deepEqual([b.get('hangman.v1', 'current'), stored()], [{ n: 'B' }, { n: 'A' }]);
  assert.ok(rows.has(`${PLAYER}|hangman.v1|settings`));

  // The next page on the same device can ask.
  const page = await import(`../sync.js?d=${++n}`);
  let asked = 0;
  page.setConflictResolver(async () => { asked++; return 'remote'; });
  await b.on(() => page.sync());
  await b.on(() => page.sync());
  assert.equal(asked, 1);
  assert.deepEqual(b.get('hangman.v1', 'current'), { n: 'A' });
});

test('a device that played before it was in step merges, rather than overwriting', async () => {
  const a = await device();
  const b = await device();
  a.set('nonogram.v1', 'solved', { heart: { best: 90 } });
  b.set('nonogram.v1', 'solved', { heart: { best: 60 }, star: { best: 30 } });
  await a.run();
  await b.run(); // B's first write conflicts (version 0 is taken), merges, writes again
  await a.run();
  assert.deepEqual(a.get('nonogram.v1', 'solved'), { heart: { best: 60 }, star: { best: 30 } });
});

test('a change from elsewhere to the game on screen stops saving and reloads the page', async () => {
  const a = await device();
  const b = await device();
  const { userStorage } = await import('../household.js');
  a.set('sudoku.v1', 'current', { moves: 1 });
  await a.run();
  await b.on(() => b.sync.syncAtStart('sudoku.v1'));
  assert.deepEqual(b.get('sudoku.v1', 'current'), { moves: 1 }, 'taken before the game read it');
  assert.equal(reloads, 0);

  a.set('sudoku.v1', 'current', { moves: 2 });
  await a.run();
  await b.run();
  assert.equal(reloads, 1);
  assert.deepEqual(b.get('sudoku.v1', 'current'), { moves: 2 });
  // The page's older copy can no longer be saved over it.
  await b.on(() => userStorage('sudoku.v1').set('current', { moves: 1 }));
  assert.deepEqual(b.get('sudoku.v1', 'current'), { moves: 2 });
});

test('signed out, or offline, nothing is sent', async () => {
  const a = await device();
  a.set('sudoku.v1', 'settings', { x: 1 });
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  await a.run();
  assert.equal(posts.length, 0);
});

test('the saves of a player added on another device arrive, even if who they are can’t be fetched at first', async () => {
  const { household } = await import('../household.js');
  const a = await device();
  await a.on(() => household());
  const kit = { player: 'player-two-0002', game: 'nonogram.v1', key: 'solved', value: '{"heart":{"best":60}}', version: 1, seq: ++seq };
  rows.set('kit', kit);
  a.set('sudoku.v1', 'settings', { x: 1 });
  await a.run();
  assert.equal(a.storage.getItem('u.player-two-0002.nonogram.v1.solved'), null);
  assert.equal(posts.length, 1, 'this device’s own saves are still sent');
  meReply = { household: { id: 'h1', username: 'Smiths' }, users: [{ id: PLAYER, name: 'Ann' }, { id: kit.player, name: 'Kit' }] };
  await a.run();
  assert.equal(a.storage.getItem('u.player-two-0002.nonogram.v1.solved'), kit.value);
});

test('a save too big to keep in step doesn’t hold up the others', async () => {
  const a = await device();
  a.set('hangman.v1', 'log', [{ word: 'x'.repeat(1500 * 1000) }]);
  a.set('sudoku.v1', 'settings', { x: 1 });
  await a.run();
  assert.deepEqual([...rows.values()].map((r) => r.key), ['settings']);
});

test('the longest Hangman history is small enough to keep in step', async () => {
  const { tooBig } = await import('../sync-rules.js');
  const round = { t: 1766864000000, gameId: 'abcdefgh1234', mode: 'circle', guesser: 'abcdefgh1234', setter: 'abcdefgh1234', word: 'W'.repeat(24), clue: 'c'.repeat(60), wrong: 6, stars: 3, solved: false };
  assert.equal(tooBig(JSON.stringify(Array(5000).fill(round))), false);
});
