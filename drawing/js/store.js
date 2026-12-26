// Everything the game saves, kept in this browser.
//
// Drawings are pictures, too big for localStorage, so they live in IndexedDB:
//   drawings: { id, createdAt, updatedAt, shape, width, height, colours, thumb }  (thumb is a small Blob)
//   images:   { id, blob }  the full picture as a PNG Blob
// Keeping the full pictures in their own store means the home screen only reads thumbnails.
// The chosen tool, colour and size are small, so they go in localStorage under "drawing.v1.".

import { DEFAULT_TOOLS } from './brushes.js';

const DB_NAME = 'drawing';
const DB_VERSION = 1;
const PREFIX = 'drawing.v1.';

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Opens the saved drawings. If IndexedDB is blocked, drawings are kept in memory only. */
export async function openStore(name = DB_NAME) {
  try {
    const db = await openDb(name);
    return idbStore(db);
  } catch {
    return memoryStore();
  }
}

function openDb(name) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('drawings')) db.createObjectStore('drawings', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}

function idbStore(db) {
  const run = (stores, mode, work) => new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
    const req = work(tx);
    if (req) req.onsuccess = () => { result = req.result; };
  });

  return {
    saved: true,
    list: async () => sortNewest(await run('drawings', 'readonly', (tx) => tx.objectStore('drawings').getAll()) || []),
    get: (id) => run('drawings', 'readonly', (tx) => tx.objectStore('drawings').get(id)),
    image: async (id) => (await run('images', 'readonly', (tx) => tx.objectStore('images').get(id)))?.blob || null,
    save: (meta, blob) => run(['drawings', 'images'], 'readwrite', (tx) => {
      tx.objectStore('images').put({ id: meta.id, blob });
      tx.objectStore('drawings').put(meta);
    }),
    remove: (id) => run(['drawings', 'images'], 'readwrite', (tx) => {
      tx.objectStore('images').delete(id);
      tx.objectStore('drawings').delete(id);
    }),
  };
}

function memoryStore() {
  const drawings = new Map();
  const images = new Map();
  return {
    saved: false,
    list: async () => sortNewest([...drawings.values()]),
    get: async (id) => drawings.get(id),
    image: async (id) => images.get(id) || null,
    save: async (meta, blob) => { drawings.set(meta.id, meta); images.set(meta.id, blob); },
    remove: async (id) => { drawings.delete(id); images.delete(id); },
  };
}

const sortNewest = (list) => list.sort((a, b) => b.updatedAt - a.updatedAt);

/** Make a copy of a saved drawing. Returns the copy's details. */
export async function copyDrawing(store, id, now = Date.now()) {
  const meta = await store.get(id);
  const blob = await store.image(id);
  if (!meta || !blob) throw new Error('not found');
  const copy = { ...meta, id: newId(), createdAt: now, updatedAt: now };
  await store.save(copy, blob);
  return copy;
}

// ----- The chosen tool, colour and size -----

export function loadTools(storage = safeStorage()) {
  try {
    const saved = JSON.parse(storage.getItem(PREFIX + 'tools') || 'null');
    return { ...DEFAULT_TOOLS, ...(saved || {}) };
  } catch {
    return { ...DEFAULT_TOOLS };
  }
}

export function saveTools(tools, storage = safeStorage()) {
  try { storage.setItem(PREFIX + 'tools', JSON.stringify(tools)); } catch { /* not saved; that's fine */ }
}

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    s.getItem('x');
    return s;
  } catch {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  }
}
