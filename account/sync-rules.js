// Which saved data is kept in step between devices, and how two copies are
// merged when a player has used two devices (see sync.js).
//
// Each rule is merge(base, local, remote) over parsed JSON (null when there
// is none). `base` is the copy both devices last agreed on, so a rule can
// tell what each side changed since. It returns { value }, or { conflict }
// when only a person can choose (two different games in progress).
//
// Only the keys listed here are sent to the server. Anything else a game
// saves (such as Chess's queue of results waiting to be uploaded) stays on
// the device.

// The most one saved key can be, in bytes, to be kept in step: enough for the
// longest Hangman history. The database's own limit is 2 MB a row.
const MAX_BYTES = 1500 * 1000;
export const tooBig = (text) => text.length * 3 > MAX_BYTES && new TextEncoder().encode(text).length > MAX_BYTES;

const changed = (now, base) => !same(now, base);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// Equal, whatever order an object's fields are in: a game that is opened and
// saved again can write them in another order.
const ordered = (_, v) => (isObj(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v);
const same = (a, b) => JSON.stringify(a ?? null, ordered) === JSON.stringify(b ?? null, ordered);

// ---------- Rules ----------

// The copy changed on this device wins; otherwise the other device's.
export const lww = (b, l, r) => ({ value: changed(l, b) ? l : r });

// Settings: like lww, field by field, so changing one setting on each device
// keeps both.
export const fields = (b, l, r) => {
  if (!isObj(l) || !isObj(r)) return lww(b, l, r);
  const out = { ...r };
  for (const k of Object.keys(l)) if (changed(l[k], b?.[k])) out[k] = l[k];
  return { value: out };
};

// True once true anywhere ("has played before").
export const either = (b, l, r) => ({ value: l || r || null });

// A game in progress. Played on one device only: that one. Played on both:
// ask. Finished (deleted) on one and played on the other: keep playing.
export const game = (b, l, r) => {
  if (same(l, r)) return { value: l };
  if (!changed(l, b)) return { value: r };
  if (!changed(r, b)) return { value: l };
  if (l == null) return { value: r };
  if (r == null) return { value: l };
  return { conflict: true };
};

// The same for a puzzle with a clock (`elapsed`). The clock runs whenever the
// puzzle is open, so only the rest of it says whether it was played. If just
// the clocks differ, this device's copy stays: its page needn't reload.
export const timedGame = (b, l, r) => {
  const play = (g) => (isObj(g) ? { ...g, elapsed: 0 } : g);
  const [pb, pl, pr] = [play(b), play(l), play(r)];
  if (same(pl, pr)) return { value: l };
  if (!changed(pl, pb)) return { value: r };
  if (!changed(pr, pb)) return { value: l };
  return game(b, l, r);
};

// Numbers that only go up (games played, won…): both devices' additions count.
export const sum = (b, l, r) => (r || 0) + ((l || 0) - (b || 0));
export const min = (b, l, r) => (l == null ? r : r == null ? l : Math.min(l, r));
export const max = (b, l, r) => (l == null ? r : r == null ? l : Math.max(l, r));

// An object of counters, one rule per field: e.g. { won: sum, best: max }.
export const counters = (spec) => (b, l, r) => {
  const out = {};
  for (const k of new Set([...Object.keys(l || {}), ...Object.keys(r || {})])) {
    const f = spec[k];
    out[k] = f ? f(b?.[k] ?? null, l?.[k] ?? null, r?.[k] ?? null) : (changed(l?.[k], b?.[k]) ? l?.[k] : r?.[k] ?? l?.[k]);
  }
  return out;
};

// A map whose every entry is merged by `inner` (inner returns a plain value).
export const eachKey = (inner) => (b, l, r) => {
  if (l == null && r == null) return { value: null };
  const out = {};
  for (const k of new Set([...Object.keys(l || {}), ...Object.keys(r || {})])) {
    out[k] = inner(b?.[k] ?? null, l?.[k] ?? null, r?.[k] ?? null);
  }
  return { value: out };
};

// A map of lists, each list joined without repeats (puzzles seen per level).
export const joinLists = eachKey((b, l, r) => [...new Set([...(r || []), ...(l || [])])]);

// A list of records with an id: both devices' records, newest first. Where
// both have the same record, the newer copy (by `at`) is kept.
export const byId = (idKey, keep, at = 'at') => (b, l, r) => {
  if (l == null && r == null) return { value: null };
  const all = new Map();
  for (const item of [...(r || []), ...(l || [])]) {
    const id = item?.[idKey];
    if (id == null) continue;
    const had = all.get(id);
    if (!had || (item[at] || 0) >= (had[at] || 0)) all.set(id, item);
  }
  return { value: [...all.values()].sort((x, y) => (y[at] || 0) - (x[at] || 0)).slice(0, keep) };
};

// A list of records with an id, where removing counts too (Hangman's scores
// can be reset, and a quit game's words dropped): records added on either
// device are kept, and records removed on either device stay removed. Where
// both have the same record, the copy changed here wins. Kept in order of
// `order` (oldest first), at most `keep`.
export const list3 = (idOf, { keep = Infinity, order = () => 0 } = {}) => (b, l, r) => {
  if (l == null && r == null) return { value: null };
  const index = (list) => new Map((list || []).map((x) => [idOf(x), x]));
  const B = index(b), L = index(l), R = index(r);
  const out = new Map();
  for (const [id, x] of R) if (!(B.has(id) && !L.has(id))) out.set(id, x);
  for (const [id, x] of L) if (!(B.has(id) && !R.has(id)) && (!R.has(id) || changed(x, B.get(id)))) out.set(id, x);
  const list = [...out.values()].sort((x, y) => order(x) - order(y));
  return { value: list.length || (l && l.length) || (r && r.length) ? list.slice(-keep) : (l ?? r) };
};

// One of Drawing's pictures (see pictures.js): changed on both devices, the
// one the server has. pictures.js then sees that this device's picture isn't
// the one listed, and keeps it as a new drawing. Deleted on one and changed on
// the other, the changed one.
export const picture = (b, l, r) => {
  const g = game(b, l, r);
  if (!g.conflict) return g;
  return { value: r.deleted && !l.deleted ? l : r };
};

// The better of the two copies, by `score` (Word Tiles' best word).
export const best = (score) => (b, l, r) => ({ value: l == null ? r : r == null ? l : score(l) >= score(r) ? l : r });

// Nonogram's solved puzzles: every puzzle solved anywhere, each with its
// fastest time.
export const solved = eachKey((b, l, r) => (l == null ? r : r == null ? l : (l.best ?? Infinity) <= (r.best ?? Infinity) ? l : r));

// Backgammon's running scores between pairs of names on one device:
// [{ key, names, wins: [a, b], at }]. Points won on both devices count.
export const pairRecords = (b, l, r) => {
  if (l == null && r == null) return { value: null };
  const index = (list) => new Map((list || []).map((x) => [x.key, x]));
  const B = index(b), L = index(l), R = index(r);
  const out = [];
  for (const key of new Set([...L.keys(), ...R.keys()])) {
    const ref = R.get(key) || L.get(key);
    // Line a record's wins up with `ref`'s order of names.
    const wins = (x) => {
      if (!x) return [0, 0];
      return x.names[0].toLowerCase() === ref.names[0].toLowerCase() ? x.wins : [x.wins[1], x.wins[0]];
    };
    const [wb, wl, wr] = [wins(B.get(key)), wins(L.get(key)), wins(R.get(key))];
    out.push({ ...ref, wins: [sum(wb[0], wl[0], wr[0]), sum(wb[1], wl[1], wr[1])], at: Math.max(L.get(key)?.at || 0, R.get(key)?.at || 0) });
  }
  return { value: out.sort((x, y) => y.at - x.at).slice(0, 20) };
};

const t = (x) => x.t || x.createdAt || 0;

// ---------- What each game keeps in step ----------
// Keys ending in ".*" match any key that starts with what comes before.

export const GAMES = {
  'drawing.v1': {
    name: 'Drawing',
    keys: { tools: fields, 'pic.*': picture },
  },
  'tug.v1': {
    name: 'Tug of War',
    keys: {
      settings: fields,
      setup: lww,
      // Per kind of sums practised: the copy practised most recently.
      levels: (b, l, r) => {
        const merged = eachKey((bb, ll, rr) => (ll == null ? rr : rr == null ? ll : (ll.at || 0) >= (rr.at || 0) ? ll : rr))(b, l, r).value;
        return { value: merged && Object.fromEntries(Object.entries(merged).sort((x, y) => (y[1]?.at || 0) - (x[1]?.at || 0)).slice(0, 20)) };
      },
      misses: lww,
    },
  },
  'hangman.v1': {
    name: 'Hangman',
    keys: {
      settings: fields,
      current: game,
      players: list3((p) => p.id, { order: (p) => p.createdAt || 0 }),
      log: list3((e) => `${e.t}|${e.gameId}|${e.guesser}|${e.word}`, { keep: 5000, order: t }),
      games: list3((g) => g.id, { keep: 1000, order: t }),
    },
  },
  'sudoku.v1': {
    name: 'Sudoku',
    keys: {
      settings: fields,
      current: timedGame,
      stats: eachKey(counters({ started: sum, solved: sum, total: sum, clean: sum, best: min })),
      played: joinLists,
    },
  },
  'nonogram.v1': {
    name: 'Nonogram',
    keys: { settings: fields, solved, 'game.*': timedGame },
  },
  'chess.v1': {
    name: 'Chess',
    keys: { ai: game, lbHousehold: lww },
  },
  'backgammon.v1': {
    name: 'Backgammon',
    keys: { ai: game, local: game, records: pairRecords, played: either, localNames: lww, localSeats: lww, cube: lww, lbHousehold: lww },
  },
  'words.v1': {
    name: 'Word Tiles',
    keys: {
      ai: game,
      local: game,
      stats: eachKey(counters({ won: sum, lost: sum, best: max })),
      results: byId('id', 20),
      online: byId('room', 12),
      bestWord: best((w) => w.score || 0),
      played: either,
      level: lww,
      localNames: lww,
      localSeats: lww,
    },
  },
};

// The rule for one game's key, or null if it stays on the device.
export function ruleFor(gameKey, key) {
  const g = GAMES[gameKey];
  if (!g) return null;
  if (g.keys[key]) return g.keys[key];
  for (const [k, rule] of Object.entries(g.keys)) if (k.endsWith('.*') && key.startsWith(k.slice(0, -1))) return rule;
  return null;
}

export const gameName = (gameKey) => GAMES[gameKey]?.name || gameKey;
