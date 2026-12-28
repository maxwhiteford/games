// The household on a device: moving existing data to the first player, and
// keeping each player's saves apart.

import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  const s = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    map: m,
  };
  // Object.keys(localStorage) lists the keys, as in a browser.
  return new Proxy(s, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined) });
}

let n = 0;
async function fresh(init) {
  globalThis.localStorage = fakeStorage(init);
  return import(`../household.js?fresh=${++n}`);
}

test('first run: the Chess player becomes the first player, with everything saved so far', async () => {
  const H = await fresh({
    'chess.v1.player': JSON.stringify({ id: 'abc-123-chess', display_name: 'Ada', rating: 1012 }),
    'sudoku.v1.stats': JSON.stringify({ easy: { played: 3 } }),
    'hangman.v1.settings': JSON.stringify({ sounds: false }),
    'unrelated.key': '"x"',
  });
  const me = H.currentUser();
  assert.deepEqual(me, { id: 'abc-123-chess', name: 'Ada' });
  assert.equal(H.isSignedIn(), false);
  assert.deepEqual(H.userStorage('sudoku.v1').get('stats'), { easy: { played: 3 } });
  assert.deepEqual(H.userStorage('chess.v1').get('player').rating, 1012);
  assert.equal(H.userLocalStorage().getItem('hangman.v1.settings'), '{"sounds":false}');
  assert.equal(localStorage.getItem('sudoku.v1.stats'), '{"easy":{"played":3}}', 'the old copy is kept');
  assert.equal(localStorage.getItem('u.abc-123-chess.unrelated.key'), null);
  assert.equal(H.drawingsDb(), 'drawing', 'existing drawings stay with the first player');
});

test('first run on a new device: one player called Player 1', async () => {
  const H = await fresh({});
  assert.equal(H.users().length, 1);
  assert.equal(H.currentUser().name, 'Player 1');
  assert.match(H.currentUser().id, /^[0-9a-f-]{36}$/);
});

test('players keep their saves apart, and switching changes whose saves are used', async () => {
  const H = await fresh({});
  const first = H.currentUser();
  H.userStorage('nonogram.v1').set('solved', { a: 1 });
  const ben = H.addLocalUser('  Ben  ');
  assert.equal(ben.name, 'Ben');
  assert.ok(H.setCurrentUser(ben.id));
  assert.equal(H.userStorage('nonogram.v1').get('solved'), null);
  H.userStorage('nonogram.v1').set('solved', { b: 1 });
  assert.notEqual(H.drawingsDb(), 'drawing');
  H.setCurrentUser(first.id);
  assert.deepEqual(H.userStorage('nonogram.v1').get('solved'), { a: 1 });
  assert.equal(H.setCurrentUser('nobody'), false);
});

test('removing a player deletes their saves; the last player stays', async () => {
  const H = await fresh({});
  const a = H.currentUser();
  const b = H.addLocalUser('B');
  H.userStorage('words.v1', b.id).set('stats', { games: 2 });
  assert.ok(H.hasData(b.id));
  assert.ok(H.removeLocalUser(b.id));
  assert.equal(H.hasData(b.id), false);
  assert.equal(H.removeLocalUser(a.id), false);
});

test('moving a player’s data, with or without overwriting', async () => {
  const H = await fresh({});
  const a = H.currentUser();
  const b = H.addLocalUser('B');
  H.userStorage('sudoku.v1', a.id).set('stats', 'from a');
  H.userStorage('sudoku.v1', a.id).set('settings', 'a settings');
  H.userStorage('sudoku.v1', b.id).set('stats', 'from b');
  H.moveUserData(a.id, b.id, { onlyMissing: true });
  assert.equal(H.userStorage('sudoku.v1', b.id).get('stats'), 'from b');
  assert.equal(H.userStorage('sudoku.v1', b.id).get('settings'), 'a settings');
  assert.equal(H.hasData(a.id), false);
});

test('signing in takes the server’s players; signing out starts a fresh device household', async () => {
  const H = await fresh({});
  const local = H.currentUser();
  H.applyServer({ household: { id: 'h1', username: 'Smiths' }, users: [{ id: 'u1', name: 'Ann' }, { id: local.id, name: 'Kit' }] });
  assert.equal(H.isSignedIn(), true);
  assert.equal(H.username(), 'Smiths');
  assert.equal(H.currentUser().id, local.id, 'still the same player');
  assert.equal(H.currentUser().name, 'Kit');
  H.signOutHere();
  assert.equal(H.isSignedIn(), false);
  assert.equal(H.users().length, 1);
  assert.notEqual(H.currentUser().id, local.id);
});

test('players who don’t join the household are remembered, and come back when the device signs out', async () => {
  const H = await fresh({});
  const [a, b] = [H.currentUser(), H.addLocalUser('Bo')];
  H.userStorage('sudoku.v1', b.id).set('stats', { x: 1 });
  H.leavePlayers([a, b]);
  H.applyServer({ household: { id: 'h1', username: 'Smiths' }, users: [{ id: 'u1', name: 'Ann' }, { id: a.id, name: 'Player 1' }] });
  assert.deepEqual(H.leftPlayers(), [{ id: b.id, name: 'Bo' }]);
  H.signOutHere();
  assert.deepEqual(H.users(), [{ id: b.id, name: 'Bo' }]);
  assert.equal(H.currentUser().id, b.id);
  assert.deepEqual(H.leftPlayers(), []);
  // Once they have joined, they aren't.
  H.leavePlayers([b]);
  H.applyServer({ household: { id: 'h1', username: 'Smiths' }, users: [{ id: 'u1', name: 'Ann' }] });
  H.playerJoined(b.id);
  H.signOutHere();
  assert.equal(H.users()[0].name, 'Player 1');
});

test('when there is no room to move a save, it stays where it was', async () => {
  const H = await fresh({});
  const a = H.currentUser(), b = H.addLocalUser('B');
  H.userStorage('sudoku.v1', a.id).set('stats', 'mine');
  const { setItem } = localStorage;
  localStorage.setItem = (k, v) => { if (k.startsWith(`u.${b.id}.`)) throw new Error('full'); setItem(k, v); };
  H.moveUserData(a.id, b.id);
  assert.equal(H.userStorage('sudoku.v1', a.id).get('stats'), 'mine');
});

test('moving a player’s drawings adds them to the other’s, wherever each is kept', async () => {
  globalThis.localStorage = fakeStorage({});
  const H = await import('../household.js');
  const { moveDrawings, hasDrawings } = await import('../drawings.js');
  const dbs = new Map();
  const open = async (name) => {
    if (!dbs.has(name)) dbs.set(name, new Map());
    const m = dbs.get(name);
    return { saved: true, list: async () => [...m.values()].map((x) => x.meta), image: async (id) => m.get(id).blob, save: async (meta, blob) => { m.set(meta.id, { meta, blob }); }, remove: async (id) => { m.delete(id); } };
  };
  const first = H.currentUser(); // its drawings are in "drawing"
  await (await open(H.drawingsDb(first.id))).save({ id: 'd1' }, 'one');
  await (await open(H.drawingsDb('other'))).save({ id: 'd2' }, 'two');
  await moveDrawings(first.id, 'other', open);
  assert.deepEqual([...dbs.get(H.drawingsDb('other')).keys()].sort(), ['d1', 'd2']);
  assert.equal(await hasDrawings(first.id, open), false);
  // Somewhere that can't keep them: nothing is removed.
  await assert.rejects(moveDrawings('other', 'third', async (n) => (n.includes('third') ? { ...(await open(n)), saved: false } : open(n))));
  assert.equal(await hasDrawings('other', open), true);
});
