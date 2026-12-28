// Drawing's pictures kept in step (pictures.js): what a device does when its
// pictures and the household's list of them differ.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

function fakeStorage() {
  const m = new Map();
  const s = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  return new Proxy(s, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined) });
}

// A drawing store like drawing/js/store.js's, in memory.
function fakeDrawings() {
  const drawings = new Map(), images = new Map();
  return {
    saved: true, drawings, images,
    list: async () => [...drawings.values()],
    get: async (id) => drawings.get(id),
    image: async (id) => images.get(id) || null,
    save: async (meta, blob) => { drawings.set(meta.id, meta); images.set(meta.id, blob); },
    remove: async (id) => { drawings.delete(id); images.delete(id); },
  };
}

const PLAYER = 'pic-player-0001';
let current = null; // the device under test, stopped after each test
let rows, seq, pictures, deletes;

// The server: saved data (as server/data.js) and pictures (as server/pictures.js).
async function server(url, opts = {}) {
  const method = opts.method || 'GET';
  const ok = (data) => ({ ok: true, status: 200, json: async () => data, blob: async () => data });
  const pic = String(url).match(/pictures\/([\w-]+)\/([\w-]+)(?:\/(\d+)\?part=(\w+))?$/);
  if (pic) {
    const [, player, id, v, part] = pic;
    if (method === 'DELETE') { deletes.push(id); return ok({ ok: true }); }
    const key = `${player}/${id}/${v}.${part}`;
    if (method === 'PUT') { pictures.set(key, opts.body); return ok({ ok: true }); }
    return pictures.has(key) ? ok(pictures.get(key)) : { ok: false, status: 404, json: async () => ({}) };
  }
  if (method === 'GET') {
    const since = Number(new URL(url, 'http://x').searchParams.get('since')) || 0;
    const items = [...rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
    return ok({ items, cursor: items.length ? items.at(-1).seq : since, more: false });
  }
  const { items } = JSON.parse(opts.body);
  return ok({
    results: items.map((it) => {
      const k = `${it.player}|${it.game}|${it.key}`;
      const cur = rows.get(k);
      if ((cur?.version || 0) !== it.version) return { conflict: true, ...(cur || { ...it, value: null, version: 0 }) };
      rows.set(k, { ...it, version: it.version + 1, seq: ++seq });
      return { ok: true, version: it.version + 1 };
    }),
  });
}

// What another device put on the server: a picture and its entry in the list.
function elsewhere(meta, blob = 'their picture') {
  if (blob) pictures.set(`${PLAYER}/${meta.id}/${meta.updatedAt}.full`, blob);
  const k = `${PLAYER}|drawing.v1|pic.${meta.id}`;
  const cur = rows.get(k);
  const value = JSON.stringify(meta.deleted ? meta : { ...meta, v: String(meta.updatedAt) });
  rows.set(k, { player: PLAYER, game: 'drawing.v1', key: `pic.${meta.id}`, value, version: (cur?.version || 0) + 1, seq: ++seq });
}
const listed = (id) => JSON.parse(localStorage.getItem(`u.${PLAYER}.drawing.v1.pic.${id}`));

let n = 0;
async function device(store) {
  const { keepPicturesInStep } = await import(`../pictures.js?d=${++n}`);
  const wrapped = await keepPicturesInStep(store);
  current = wrapped;
  await wrapped.sync();
  return wrapped;
}

// Every device here shares one copy of sync.js: let it finish before the next test.
afterEach(async () => {
  current?.stop();
  const { sync } = await import('../sync.js');
  for (let i = 0; i < 3; i++) { await sync(); await new Promise((r) => setTimeout(r, 5)); }
});

beforeEach(() => {
  rows = new Map(); seq = 0; pictures = new Map(); deletes = [];
  globalThis.localStorage = fakeStorage();
  localStorage.setItem('site.v1.household', JSON.stringify({ id: 'h1', username: 'Smiths', signedIn: true, users: [{ id: PLAYER, name: 'Ann' }], current: PLAYER }));
  globalThis.fetch = server;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  globalThis.location = { reload: () => { throw new Error('should not reload'); } };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
});

test('a drawing made here is sent: picture first, then its entry in the list', async () => {
  const store = fakeDrawings();
  await store.save({ id: 'mine1', updatedAt: 10, shape: 'square', thumb: 'small' }, 'my picture');
  await device(store);
  assert.equal(pictures.get(`${PLAYER}/mine1/10.full`), 'my picture');
  assert.equal(pictures.get(`${PLAYER}/mine1/10.thumb`), 'small');
  assert.deepEqual(listed('mine1'), { id: 'mine1', updatedAt: 10, shape: 'square', v: '10' });
});

test('a drawing from another device is fetched; a newer version of it replaces this one', async () => {
  elsewhere({ id: 'theirs', updatedAt: 5, shape: 'wide' });
  const store = fakeDrawings();
  const w = await device(store);
  assert.equal(store.images.get('theirs'), 'their picture');
  assert.equal(store.drawings.get('theirs').shape, 'wide');

  elsewhere({ id: 'theirs', updatedAt: 9, shape: 'wide' }, 'their new picture');
  await w.sync();
  // The data sync is what brings the new entry; run it, then the pictures.
  const { sync } = await import('../sync.js');
  await sync();
  await w.sync();
  assert.equal(store.images.get('theirs'), 'their new picture');
  assert.equal(store.drawings.size, 1);
});

test('changed on both devices: both versions are kept', async () => {
  elsewhere({ id: 'both', updatedAt: 5 });
  const store = fakeDrawings();
  const w = await device(store);
  // Changed here (not yet sent) and there.
  await store.save({ id: 'both', updatedAt: 7 }, 'my change');
  elsewhere({ id: 'both', updatedAt: 8 }, 'their change');
  const { sync } = await import('../sync.js');
  await sync();
  await w.sync();
  const all = [...store.drawings.values()];
  assert.equal(all.length, 2);
  assert.equal(store.images.get('both'), 'their change');
  const copy = all.find((d) => d.id !== 'both');
  assert.equal(store.images.get(copy.id), 'my change');
  assert.ok(listed(copy.id).v, 'the copy is sent too');
});

test('coming back online with a change made on both devices: both are kept, without a sync first', async () => {
  elsewhere({ id: 'both', updatedAt: 5 });
  const store = fakeDrawings();
  const w = await device(store);
  await store.save({ id: 'both', updatedAt: 7 }, 'my change');
  elsewhere({ id: 'both', updatedAt: 8 }, 'their change');
  await w.sync();
  assert.deepEqual([...store.images.values()].sort(), ['my change', 'their change']);
  assert.equal(store.images.get('both'), 'their change');
});

test('both devices send a change at the same moment: the one the server didn’t take is kept as a new drawing', async () => {
  for (const theirs of [6, 9]) { // whichever was drawn first
    const id = `same${theirs}`;
    elsewhere({ id, updatedAt: 5 });
    const store = fakeDrawings();
    const w = await device(store);
    await store.save({ id, updatedAt: 7 }, 'my change');
    // Theirs is listed just after this device looked, as its picture goes up.
    globalThis.fetch = (url, opts) => {
      if (opts?.method === 'PUT' && String(url).includes('/7?')) { globalThis.fetch = server; elsewhere({ id, updatedAt: theirs }, 'their change'); }
      return server(url, opts);
    };
    await w.sync();
    assert.equal(store.images.get(id), 'their change');
    assert.equal([...store.images.values()].filter((b) => b === 'my change').length, 1);
    w.stop();
  }
});

test('a change the other device carried on from isn’t kept twice, and its deletion counts', async () => {
  elsewhere({ id: 'cont', updatedAt: 5 });
  const store = fakeDrawings();
  const w = await device(store);
  // Sent from here at 7, but this page closed before noting it was taken.
  await store.save({ id: 'cont', updatedAt: 7 }, 'my change');
  elsewhere({ id: 'cont', updatedAt: 9, after: [7, 5] }, 'carried on');
  await w.sync();
  assert.deepEqual([...store.images.values()], ['carried on']);

  await store.save({ id: 'cont', updatedAt: 11 }, 'my next change');
  elsewhere({ id: 'cont', deleted: true, updatedAt: 12, after: [11, 9, 7, 5] }, null);
  await w.sync();
  assert.equal(store.drawings.size, 0);
});

test('the server keeps a picture another device may still be about to list', async () => {
  const { handlePictures } = await import('../server/pictures.js');
  const files = new Map();
  let v = null;
  const env = {
    DB: { prepare: (q) => ({ bind: () => ({ first: async () => (/game_data/.test(q) ? v && { value: JSON.stringify({ v }) } : { 1: 1 }) }) }) },
    PICTURES: {
      put: async (k, b) => { files.set(k, b); },
      list: async ({ prefix }) => ({ objects: [...files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
      delete: async (keys) => { for (const k of keys) files.delete(k); },
    },
  };
  const put = (n) => handlePictures(new Request(`http://x/?part=full`, { method: 'PUT', body: 'x', headers: { 'Content-Type': 'image/png' } }), env, 'h1', `/pictures/player01/draw01/${n}`);
  const kept = () => [...files.keys()].map((k) => Number(k.match(/(\d+)\.full/)[1])).sort((a, b) => a - b);
  await put(5); v = '5';
  await put(8);
  await put(7);
  assert.deepEqual(kept(), [5, 7, 8]);
  v = '8';
  await put(10);
  assert.deepEqual(kept(), [8, 10]);
});

test('deleted elsewhere: deleted here, unless it was changed here since', async () => {
  elsewhere({ id: 'gone', updatedAt: 5 });
  elsewhere({ id: 'kept', updatedAt: 5 });
  const store = fakeDrawings();
  const w = await device(store);
  assert.equal(store.drawings.size, 2);
  await store.save({ id: 'kept', updatedAt: 6 }, 'changed here');
  elsewhere({ id: 'gone', deleted: true, updatedAt: 9 }, null);
  elsewhere({ id: 'kept', deleted: true, updatedAt: 9 }, null);
  const { sync } = await import('../sync.js');
  await sync();
  await w.sync();
  assert.deepEqual([...store.drawings.keys()], ['kept']);
  assert.equal(listed('kept').v, '6', 'the change is sent again');
});

test('deleting here marks it deleted for the other devices, and removes the pictures', async () => {
  const store = fakeDrawings();
  await store.save({ id: 'bye', updatedAt: 3 }, 'pic');
  const w = await device(store);
  await w.remove('bye');
  assert.equal(listed('bye').deleted, true);
  assert.deepEqual(deletes, ['bye']);
});

test('the drawing open on screen is left alone until it is closed', async () => {
  elsewhere({ id: 'open', updatedAt: 5 });
  const store = fakeDrawings();
  const w = await device(store);
  w.editing = 'open';
  elsewhere({ id: 'open', updatedAt: 9 }, 'newer');
  const { sync } = await import('../sync.js');
  await sync();
  await w.sync();
  assert.equal(store.images.get('open'), 'their picture');
  w.editing = null;
  await w.sync();
  assert.equal(store.images.get('open'), 'newer');
});
