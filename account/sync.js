// Keeps each player's saved games in step between a signed-in household's
// devices. Signed out, it does nothing: everything stays on the device.
//
// How it works:
//  - Each saved key a game keeps in step (sync-rules.js) is sent to the
//    server (server/data.js) with the version it was based on. Next to it,
//    the device keeps that version and the copy it was based on (`s.<player>.
//    <game>.<key>`). A key whose copy differs from that base has changed here.
//  - Fetching what changed elsewhere: a key that hasn't changed here takes
//    the other copy; one that has is merged by its rule, which sees the base,
//    this device's copy and the other one.
//  - Sending: the server keeps a write only if nobody else wrote since. If
//    someone did, it sends their copy back, which is merged, and sent again.
//
// When: as a game opens (it waits up to a moment, before reading its saves),
// a few seconds after it saves, when the page is hidden, and when it comes
// back. The game on screen holds its data in memory, so if something from
// another device changes that game's data while it is open, saving stops at
// once and the page reloads to show the merged copy.

import { household, isSignedIn, api, currentUser, onWrite, freezeWrites, refresh } from './household.js';
import { ruleFor, gameName, tooBig } from './sync-rules.js';

const STATE = 'site.v1.sync'; // { household, cursor, format }
// Going up makes every device fetch everything once more. 2: devices could
// have missed the saves of a player added on another device. 3: the server's
// counter could go backwards when a player was removed.
const FORMAT = 3;
const DATA = /^u\.([\w-]+)\.([a-z]+\.v\d+)\.(.+)$/;
const META = /^s\.([\w-]+)\.([a-z]+\.v\d+)\.(.+)$/;
const CHUNK = 50;

const raw = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const setRaw = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* full */ } };
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const text = (v) => (v == null ? null : JSON.stringify(v));
const dataKey = (p, g, k) => `u.${p}.${g}.${k}`;
const metaKey = (p, g, k) => `s.${p}.${g}.${k}`;
const getMeta = (p, g, k) => parse(raw(metaKey(p, g, k))) || { v: 0, base: null };
const setMeta = (p, g, k, m) => setRaw(metaKey(p, g, k), JSON.stringify(m));
// The copy of a key that this device and the server last agreed on.
export const agreed = (p, g, k) => parse(getMeta(p, g, k).base);
const players = () => new Set(household().users.map((u) => u.id));

let open = null;       // { player, game, watch }: the game on this page, whose data is in memory
let changedHere = [];  // keys changed by the latest sync: [{ player, game, key }]
const listeners = new Set();
let started = true;    // false while a game waits for its first sync
let mustReload = false;
let resolver = null;

// Asks which of two games in progress to keep: resolves to 'local' or
// 'remote'. account/ui.js sets one that shows a sheet. The kids' games don't
// load it: there, both copies stay as they are until a page that can ask.
export const setConflictResolver = (fn) => { resolver = fn; };

// ---------- Merging what came from another device ----------

// Resolves to false if the two copies clash and nobody could be asked. This
// device's copy then still counts as changed, so it is sent again, and comes
// back to be asked about, whenever the next page syncs.
async function take(item) {
  const { player, game, key, value, version } = item;
  if (!ruleFor(game, key) || !players().has(player)) return true;
  const k = dataKey(player, game, key);
  const local = raw(k);
  const meta = getMeta(player, game, key);
  let next;
  if (local === value) next = local;
  else if (local === meta.base) next = value; // not changed here
  else {
    const r = ruleFor(game, key)(parse(meta.base), parse(local), parse(value));
    if (r.conflict) {
      if (!resolver) return false;
      const choice = await resolver({ game, name: gameName(game), key, player, updated: item.updated });
      next = choice === 'remote' ? value : local;
    } else next = text(r.value);
  }
  setMeta(player, game, key, { v: version, base: value });
  if (next !== local) {
    changedHere.push({ player, game, key });
    if (started && open && open.player === player && open.game === game && open.watch(key)) {
      // The game on screen has this in memory: stop it saving over the new copy.
      freezeWrites();
      mustReload = true;
    }
    setRaw(k, next);
  }
  return true;
}

// ---------- Fetching and sending ----------

// Saves came for a player this device hasn't heard of (added on another
// device): asks the server who is in the household now.
async function meetPlayers() {
  const was = household().id;
  await refresh();
  if (!isSignedIn() || household().id !== was) throw new Error('signed out');
  if (open && currentUser().id !== open.player) {
    // Whoever was playing has gone from the household.
    if (started) { freezeWrites(); mustReload = true; } else open.player = currentUser().id;
  }
}

async function pull() {
  const h = household();
  const id = h.id || h.username;
  let st = parse(raw(STATE));
  if (!st || st.household !== id || st.format !== FORMAT) st = { household: id, cursor: 0, format: FORMAT };
  for (let page = 0; page < 100; page++) {
    const r = await api(`data?since=${st.cursor}`);
    const known = () => { const ids = players(); return r.items.every((x) => ids.has(x.player)); };
    if (!known()) await meetPlayers();
    for (const item of r.items) await take(item);
    if (!known()) break; // don't move past saves that couldn't be taken
    st.cursor = r.cursor;
    setRaw(STATE, JSON.stringify(st));
    if (!r.more) break;
  }
}

// Everything changed here since it was last in step.
function changes() {
  const ids = players();
  const seen = new Set();
  const out = [];
  for (const k of Object.keys(localStorage)) {
    const m = k.match(DATA) || k.match(META);
    if (!m) continue;
    const [, player, game, key] = m;
    const id = `${player}|${game}|${key}`;
    if (seen.has(id) || !ids.has(player) || !ruleFor(game, key)) continue;
    seen.add(id);
    const value = raw(dataKey(player, game, key));
    const meta = getMeta(player, game, key);
    if (value != null && tooBig(value)) continue; // stays on this device, and doesn't hold up the rest
    if (value !== meta.base) out.push({ player, game, key, value, version: meta.v });
  }
  return out;
}

async function push({ keepalive = false } = {}) {
  for (let round = 0; round < 4; round++) {
    const items = changes();
    if (!items.length) return;
    let conflicts = 0;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = items.slice(i, i + CHUNK);
      const { results } = await api('data', 'POST', { items: batch }, { keepalive });
      for (let j = 0; j < batch.length; j++) {
        const it = batch[j], res = results[j] || {};
        if (res.ok) setMeta(it.player, it.game, it.key, { v: res.version, base: it.value });
        else if (res.conflict && await take(res)) conflicts++;
      }
    }
    if (!conflicts) return;
  }
}

// Resolves to true if it got what changed elsewhere.
async function run() {
  if (!isSignedIn() || !navigator.onLine) return false;
  changedHere = [];
  let fetched = false;
  try {
    await pull();
    fetched = true;
    await push();
  } catch { /* offline or signed out: try again later */ }
  if (mustReload) { location.reload(); return fetched; }
  if (changedHere.length) for (const fn of listeners) { try { fn(changedHere); } catch { /* keep going */ } }
  return fetched;
}

// Told, after each sync, which saved keys it changed on this device.
// Returns a function that stops telling it.
export const onSynced = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

let running = null;
let again = false;
// Brings this device and the server into step. Safe to call any time.
// Resolves to true if this device now has what changed elsewhere.
export function sync() {
  if (running) { again = true; return running; }
  running = (async () => {
    let fetched;
    do { again = false; fetched = await run(); } while (again && !mustReload);
    return fetched;
  })().finally(() => { running = null; });
  return running;
}

// Sends what changed here, without waiting for anything else (the page is
// going away).
function flush() {
  if (running || !isSignedIn() || !navigator.onLine) return;
  push({ keepalive: true }).catch(() => {});
}

// A few seconds after a save, at most once in that time.
let timer = null;
function soon() {
  if (timer || !isSignedIn()) return;
  timer = setTimeout(() => { timer = null; sync(); }, 10000);
}

let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  onWrite((key) => { const m = key.match(DATA); if (m && ruleFor(m[2], m[3])) soon(); });
  document.addEventListener('visibilitychange', () => {
    // Hidden: let the game save first (its own listener), then send.
    if (document.hidden) setTimeout(flush, 0);
    else sync();
  });
  window.addEventListener('pagehide', () => setTimeout(flush, 0));
  window.addEventListener('online', () => sync());
}

// For a game: call before it reads its saves. Waits for the first sync, but
// not for long, so a slow connection never holds the game up.
// `watch(key)` says which of the game's keys it holds in memory (all, unless
// it says otherwise): a change to one of those from another device reloads
// the page.
export async function syncAtStart(gameKey, { timeout = 2500, watch = () => true } = {}) {
  open = { player: currentUser().id, game: gameKey, watch };
  listen();
  if (!isSignedIn() || !navigator.onLine) return;
  started = false;
  await Promise.race([sync(), new Promise((r) => setTimeout(r, timeout))]);
  started = true;
}

// For pages that show no game (the home page, the household page).
export function startSync() {
  listen();
  return sync();
}
