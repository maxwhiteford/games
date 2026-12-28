// The household on this device: its users, who is playing, and whether it is
// signed in to a household account. Every game uses this module, in both
// styles, so it has no DOM or styling code.
//
// Every device always has a household. Signed out, it lives only on the
// device: you can add players and play as them, offline. Signing in (or
// creating an account) makes it the household on the server, shared by every
// device signed in to it.
//
// Each user's saved game data is kept under its own prefix,
// "u.<user id>.<game key>", so players on one device don't share progress.
//
// Saved in localStorage:
//   site.v1.household  { username, signedIn, users: [{ id, name }], current }
//   site.v1.drawings   { <user id>: <IndexedDB name> } (see drawingsDb)
//   site.v1.left       [{ id, name }] (see leftPlayers)

const KEY = 'site.v1.household';
const DRAWINGS = 'site.v1.drawings';
const LEFT = 'site.v1.left';
const API = new URL('./api/', import.meta.url).pathname; // /account/api/

// Data the games saved before households existed. On first run it becomes the
// first user's, so nobody loses progress.
const OLD_PREFIXES = ['sudoku.v1.', 'nonogram.v1.', 'chess.v1.', 'backgammon.v1.', 'words.v1.', 'hangman.v1.', 'drawing.v1.'];

const ls = {
  get(k) { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  keys() { try { return Object.keys(localStorage); } catch { return []; } },
  raw(k) { try { return localStorage.getItem(k); } catch { return null; } },
  setRaw(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

const newId = () => crypto.randomUUID();

// ---------- The household ----------

let state = null;

function save() { ls.set(KEY, state); }

export function household() {
  if (!state) state = ls.get(KEY);
  if (!state || !Array.isArray(state.users) || !state.users.length) state = firstRun();
  if (!state.users.some((u) => u.id === state.current)) { state.current = state.users[0].id; save(); }
  return state;
}

// The first time this device runs with households: one user, who gets the
// data saved so far. Named and numbered after the Chess (or Backgammon, or
// Word Tiles) player, if there is one, so their ratings come with them.
function firstRun() {
  const old = ls.get('chess.v1.player') || ls.get('backgammon.v1.player') || null;
  const id = old?.id || ls.get('words.v1.id') || newId();
  const name = (old?.display_name || ls.get('words.v1.name') || 'Player 1').slice(0, 24);
  for (const k of ls.keys()) {
    if (OLD_PREFIXES.some((p) => k.startsWith(p)) && ls.raw(`u.${id}.${k}`) == null) ls.setRaw(`u.${id}.${k}`, ls.raw(k));
  }
  // Drawings saved before households are in the IndexedDB called "drawing".
  const drawings = ls.get(DRAWINGS) || {};
  drawings[id] = 'drawing';
  ls.set(DRAWINGS, drawings);
  state = { username: null, signedIn: false, users: [{ id, name }], current: id };
  save();
  return state;
}

export const users = () => household().users;
export const currentUser = () => { const h = household(); return h.users.find((u) => u.id === h.current); };
export const isSignedIn = () => !!household().signedIn;
export const username = () => household().username;

export function setCurrentUser(id) {
  const h = household();
  if (!h.users.some((u) => u.id === id)) return false;
  h.current = id;
  save();
  return true;
}

// ---------- Each user's saved data ----------

export const userPrefix = (id = currentUser().id) => `u.${id}.`;

// Told about every save, so sync.js can send it on. And a way to stop all
// saving while the page reloads to show what came from another device (the
// game on screen would otherwise save its older copy over it).
const writeHooks = new Set();
let frozen = false;
export const onWrite = (fn) => { writeHooks.add(fn); };
export const freezeWrites = () => { frozen = true; };
const wrote = (key) => { for (const fn of writeHooks) fn(key); };

// Same as shared/ui.js storage(), but for the current user.
export function userStorage(prefix, id = currentUser().id) {
  const key = (k) => `${userPrefix(id)}${prefix}.${k}`;
  return {
    get(k, fallback = null) { const v = ls.get(key(k)); return v == null ? fallback : v; },
    set(k, value) { if (frozen) return false; const ok = ls.set(key(k), value); wrote(key(k)); return ok; },
    remove(k) { if (frozen) return; ls.remove(key(k)); wrote(key(k)); },
    // For a game that keeps its saves in memory: `fn(k)` runs when another tab
    // or window saves one of this player's keys, and `fn(null)` when this page
    // comes back into view, as any of them may have changed while it was away.
    watch(fn) {
      const tell = (k) => { if (!frozen) fn(k); };
      window.addEventListener('storage', (e) => {
        if (e.key == null) tell(null);
        else if (e.key.startsWith(key(''))) tell(e.key.slice(key('').length));
      });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) tell(null); });
      window.addEventListener('pageshow', (e) => { if (e.persisted) tell(null); });
    },
  };
}

// A Storage-like object (getItem/setItem/removeItem) for the current user,
// for games that take a Storage (Hangman, Drawing).
export function userLocalStorage(id = currentUser().id) {
  const p = userPrefix(id);
  return {
    getItem: (k) => ls.raw(p + k),
    setItem: (k, v) => { if (frozen) return; localStorage.setItem(p + k, v); wrote(p + k); },
    removeItem: (k) => { if (frozen) return; ls.remove(p + k); wrote(p + k); },
  };
}

// The IndexedDB database holding a user's drawings.
export function drawingsDb(id = currentUser().id) {
  return (ls.get(DRAWINGS) || {})[id] || `drawing-${id}`;
}

// Moves one user's saves on this device to another id (drawings.js moves the
// pictures themselves). With `onlyMissing`, a
// key the target already has is left alone (used when two players turn out
// to be the same person), unless `merge(key, fromText, targetText)` returns
// the text to keep instead.
export function moveUserData(fromId, toId, { onlyMissing = false, merge = null } = {}) {
  if (fromId === toId) return;
  const from = userPrefix(fromId), to = userPrefix(toId);
  for (const k of ls.keys()) {
    if (k.startsWith(`s.${fromId}.`)) { ls.remove(k); continue; } // sync.js's notes on the old player
    if (!k.startsWith(from)) continue;
    const value = ls.raw(k);
    const target = to + k.slice(from.length);
    const had = ls.raw(target);
    ls.remove(k); // first, so there is room for it when storage is nearly full
    // What was in step for the old player isn't for the new one: their
    // drawings are sent afresh (pictures.js).
    if (/^drawing\.v1\.(synced$|pic\.)/.test(k.slice(from.length))) continue;
    const kept = !onlyMissing || had == null ? value : merge?.(k.slice(from.length), value, had);
    if (kept != null && !ls.setRaw(target, kept)) ls.setRaw(k, value);
  }
}

// Does this user have anything saved on this device?
export const hasData = (id) => ls.keys().some((k) => k.startsWith(userPrefix(id)));

// ---------- Players on a signed-out device ----------

const clean = (name) => String(name || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

export function addLocalUser(name) {
  const h = household();
  const user = { id: newId(), name: clean(name) || `Player ${h.users.length + 1}` };
  h.users.push(user);
  save();
  return user;
}

export function renameLocalUser(id, name) {
  const user = household().users.find((u) => u.id === id);
  if (user && clean(name)) { user.name = clean(name); save(); }
}

export function removeLocalUser(id) {
  const h = household();
  if (h.users.length <= 1) return false;
  h.users = h.users.filter((u) => u.id !== id);
  for (const k of ls.keys()) if (k.startsWith(userPrefix(id)) || k.startsWith(`s.${id}.`)) ls.remove(k);
  save();
  return true;
}

// ---------- The account ----------

export async function api(path, method = 'GET', body, { keepalive = false } = {}) {
  let res;
  try {
    res = await fetch(API + path.replace(/^\//, ''), {
      method,
      keepalive,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('You’re offline. Connect to the internet and try again.');
    err.offline = true;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Server error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// Takes the household and users the server sent (after signing in, or a
// check), keeping who is playing if they are still in it.
export function applyServer({ household: hh, users: list }) {
  const h = household();
  const keep = list.some((u) => u.id === h.current) ? h.current : list[0]?.id;
  state = { id: hh.id, username: hh.username, signedIn: true, mustChange: !!hh.mustChange, users: list.map((u) => ({ id: u.id, name: u.name })), current: keep };
  save();
  return state;
}

// The device's own players from before it signed in that haven't joined the
// household: left out on purpose, or not dealt with yet. Their saves are still
// here, and they are this device's players again when it signs out.
export const leftPlayers = () => (ls.get(LEFT) || []).filter((l) => !household().users.some((u) => u.id === l.id));
export function leavePlayers(list) {
  const left = ls.get(LEFT) || [];
  ls.set(LEFT, [...left, ...list.filter((u) => !left.some((l) => l.id === u.id)).map((u) => ({ id: u.id, name: u.name }))]);
}
export const playerJoined = (id) => { ls.set(LEFT, (ls.get(LEFT) || []).filter((l) => l.id !== id)); };

// Signed out (or the session ended): back to the players this device had of
// its own, or a fresh one. The household's data stays on the device for the
// next sign in.
export function signOutHere() {
  const left = leftPlayers();
  const list = left.length ? left : [{ id: newId(), name: 'Player 1' }];
  state = { username: null, signedIn: false, users: list, current: list[0].id };
  save();
  ls.remove(LEFT);
  return state;
}

// Checks the account with the server, when signed in and online. Picks up
// renamed, added and removed players, and notices if the session has ended
// (for example after a password change on another device). Resolves to
// 'changed' if the users or who is playing changed.
export async function refresh() {
  if (!isSignedIn() || !navigator.onLine) return 'same';
  const before = JSON.stringify(household());
  try {
    applyServer(await api('me'));
  } catch (err) {
    if (err.status === 401) signOutHere();
    else return 'same';
  }
  return JSON.stringify(household()) === before ? 'same' : 'changed';
}
