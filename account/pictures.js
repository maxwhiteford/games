// Keeps Drawing's pictures in step between a signed-in household's devices.
//
// Drawing keeps each player's pictures in IndexedDB (see drawing/js/store.js).
// This wraps that store. Alongside it:
//  - A list of the player's drawings, kept in step like any saved data
//    (sync.js): a "drawing.v1.pic.<id>" key per drawing, holding its details
//    `v`, the version of the picture on the server, and `after`, the versions
//    it was made from; or `deleted: true` once it has been deleted.
//  - The pictures themselves, in R2 (server/pictures.js): the full picture
//    and its thumbnail, at an address that names the version.
//  - What this device last had in step ("drawing.v1.synced", which stays on
//    the device): { <id>: updatedAt }.
//
// Comparing the three, a drawing changed only here is sent, one changed only
// elsewhere is fetched, and one changed in both places is kept twice (this
// device's copy becomes a new drawing), so no picture is ever lost. A drawing
// deleted on one device is deleted on the others, unless it was changed there
// since. If two devices send a change at the same moment, the server takes the
// first; the other device then finds its version isn't listed, and keeps it as
// a new drawing. The drawing open on screen is left alone until it is closed.

import { isSignedIn, currentUser, userLocalStorage } from './household.js';
import { syncAtStart, sync, onSynced, agreed } from './sync.js';

const GAME = 'drawing.v1';
const PIC = 'pic.';
const API = new URL('./api/pictures/', import.meta.url).pathname;
const SOON = 15000;

const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function send(url, blob) {
  const res = await fetch(url, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'image/png' }, body: blob });
  if (!res.ok) { const err = new Error(`Server error ${res.status}`); err.status = res.status; throw err; }
}
async function fetchBlob(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (res.status === 404) return null;
  if (!res.ok) { const err = new Error(`Server error ${res.status}`); err.status = res.status; throw err; }
  return res.blob();
}

// Returns `store`, wrapped so saving and deleting are kept in step too.
// `onChange` runs when pictures arrive from (or are deleted on) another device.
export async function keepPicturesInStep(store, { onChange = () => {} } = {}) {
  await syncAtStart(GAME, { watch: () => false }); // pictures are read when shown, so no reloads
  if (!store.saved) return store; // IndexedDB blocked: nothing to keep in step

  const player = currentUser().id;
  const ls = userLocalStorage(player);
  const read = (k) => parse(ls.getItem(`${GAME}.${k}`));
  const write = (k, v) => ls.setItem(`${GAME}.${k}`, JSON.stringify(v));
  const synced = () => read('synced') || {};
  const setSynced = (id, t) => { const m = synced(); if (t == null) delete m[id]; else m[id] = t; write('synced', m); };
  const url = (id, v, part) => `${API}${player}/${id}${v ? `/${v}?part=${part}` : ''}`;
  let available = true; // false once the server says it has nowhere to keep pictures

  // This player's list of drawings: id → details.
  function listed() {
    const pre = `u.${player}.${GAME}.${PIC}`;
    const out = new Map();
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(pre)) continue;
      const v = parse(localStorage.getItem(k));
      if (v) out.set(k.slice(pre.length), v);
    }
    return out;
  }

  // An entry's version, and those it was made from.
  const versions = (entry) => [entry.updatedAt, ...(entry.after || [])].slice(0, 20);
  const gone = (entry) => ({ id: entry.id, deleted: true, updatedAt: Date.now(), after: versions(entry) });

  // Sends a drawing, made from the version `from` in the list. It counts as in
  // step once the server has taken its entry in the list (see pass).
  async function upload(meta, from = null) {
    const blob = await store.image(meta.id);
    if (!blob) return false;
    const v = String(meta.updatedAt);
    const { thumb, ...details } = meta;
    if (thumb) await send(url(meta.id, v, 'thumb'), thumb);
    await send(url(meta.id, v, 'full'), blob);
    write(PIC + meta.id, { ...details, v, ...(from ? { after: versions(from) } : {}) });
    return true;
  }

  // `first` runs once the picture has come, before it replaces this device's.
  async function download(entry, first = null) {
    const [full, thumb] = await Promise.all([fetchBlob(url(entry.id, entry.v, 'full')), fetchBlob(url(entry.id, entry.v, 'thumb')).catch(() => null)]);
    if (!full) return false; // replaced by a newer version since: the next sync brings it
    await first?.();
    const { v, after, ...details } = entry;
    await store.save({ ...details, ...(thumb ? { thumb } : {}) }, full);
    setSynced(entry.id, entry.updatedAt);
    return true;
  }

  async function pass() {
    if (!isSignedIn() || !navigator.onLine || !available) return;
    // The list must be up to date: another device may have changed a drawing.
    if (!(await sync())) return;
    let arrived = false, sent = false;
    try {
      const local = await store.list();
      const list = listed();
      const was = synced();
      for (const mine of local) {
        if (mine.id === wrapped.editing) continue;
        const there = list.get(mine.id);
        const inStep = was[mine.id];
        if (!there) { sent = (await upload(mine)) || sent; continue; }
        if (there.deleted) {
          if (inStep === mine.updatedAt || there.after?.includes(mine.updatedAt)) { await store.remove(mine.id); setSynced(mine.id, null); arrived = true; }
          else sent = (await upload(mine, there)) || sent; // changed here since: keep it
          continue;
        }
        if (there.updatedAt === mine.updatedAt) {
          if (inStep !== mine.updatedAt && agreed(player, GAME, PIC + mine.id)?.updatedAt === mine.updatedAt) setSynced(mine.id, mine.updatedAt);
          continue;
        }
        // One the other device's was made from has already been sent.
        const changedHere = inStep !== mine.updatedAt && !there.after?.includes(mine.updatedAt);
        const changedThere = inStep !== there.updatedAt;
        if (changedHere && !changedThere) sent = (await upload(mine, there)) || sent;
        else if (!changedHere) arrived = (await download(there)) || arrived;
        else {
          // Changed on both: keep this device's as a new drawing, and take the other.
          const blob = await store.image(mine.id);
          const copy = { ...mine, id: newId(), updatedAt: Date.now() };
          if (!(await download(there, () => store.save(copy, blob)))) continue;
          await upload(copy);
          arrived = sent = true;
        }
      }
      const here = new Set(local.map((d) => d.id));
      for (const [id, there] of list) {
        if (there.deleted || here.has(id) || id === wrapped.editing) continue;
        if (was[id] != null) {
          // It was here, in step, and has gone: deleted on this device.
          write(PIC + id, gone(there));
          setSynced(id, null);
          sent = true;
          continue;
        }
        arrived = (await download(there)) || arrived;
      }
    } catch (err) {
      if (err.status === 503) available = false;
    }
    if (sent) again = true; // sync sends the list, then this checks the server took it
    if (arrived) onChange();
  }

  let running = null, again = false, timer = null;
  function reconcile() {
    clearTimeout(timer); timer = null;
    if (running) { again = true; return running; }
    running = (async () => { do { again = false; await pass(); } while (again); })().finally(() => { running = null; });
    return running;
  }
  const soon = () => { if (!timer) timer = setTimeout(reconcile, SOON); };

  const wrapped = {
    ...store,
    // The drawing open on screen (drawing/js/screens/draw.js sets this).
    editing: null,
    async save(meta, blob) { await store.save(meta, blob); soon(); },
    async remove(id) {
      await store.remove(id);
      const had = read(PIC + id);
      if (had && !had.deleted) write(PIC + id, gone(had));
      setSynced(id, null);
      if (had && isSignedIn() && navigator.onLine) {
        fetch(url(id), { method: 'DELETE', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
      }
    },
    // Brings this device's pictures into step now.
    sync: reconcile,
  };

  const stopListening = onSynced((keys) => { if (keys.some((k) => k.player === player && k.game === GAME)) reconcile(); });
  const onShow = () => { if (!document.hidden) reconcile(); };
  const onOnline = () => reconcile();
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('online', onOnline);
  wrapped.stop = () => {
    stopListening(); clearTimeout(timer);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('online', onOnline);
  };
  reconcile(); // fetching pictures can take a while: Home shows them as they arrive
  return wrapped;
}
