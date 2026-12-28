// Saved game data, kept in step between a household's devices.
//
// The server is a versioned store of small JSON documents, one per player,
// game and key (for example: a player's Sudoku settings). It never looks
// inside them: each device merges (see ../sync.js and ../sync-rules.js).
//
//   GET  /data?since=<cursor>   what changed for the household since then
//   POST /data { items: [{ player, game, key, value, version }] }
//
// A write names the version it was based on. If the stored version is still
// that one, the write is kept and the version goes up by one. If not, another
// device wrote first: the reply carries the stored copy, the device merges,
// and writes again. `value` is the JSON text, or null when the device has
// deleted the key (a game in progress that has finished).
//
// Every write also takes the next number of one counter for the whole table
// (`seq`). A device remembers the highest it has seen, and next time asks
// only for what came after. So the counter must never go backwards, even when
// the rows with the highest numbers go with a removed player: the highest one
// ever deleted is kept in `game_data_floor`.

import { tooBig } from '../sync-rules.js';

const MAX_ITEMS = 50;          // per request
const MAX_KEYS = 2000;         // per player
const PAGE = 500;              // rows per GET

const GAME = /^[a-z]{2,20}\.v\d{1,3}$/;
const KEY = /^[\w.-]{1,80}$/;
const NEXT_SEQ = `(SELECT MAX(COALESCE((SELECT MAX(seq) FROM game_data), 0),
                         COALESCE((SELECT seq FROM game_data_floor WHERE id = 1), 0)) + 1)`;

const row = (r) => ({ player: r.player_id, game: r.game, key: r.key, value: r.value, version: r.version, updated: r.updated_at });

export async function getData(env, householdId, since) {
  const { results } = await env.DB.prepare(
    `SELECT d.player_id, d.game, d.key, d.value, d.version, d.seq, d.updated_at
     FROM game_data d JOIN players p ON p.id = d.player_id
     WHERE p.household_id = ? AND p.deleted_at IS NULL AND d.seq > ?
     ORDER BY d.seq LIMIT ?`,
  ).bind(householdId, Math.max(0, Math.floor(Number(since)) || 0), PAGE + 1).all();
  const more = results.length > PAGE;
  const items = results.slice(0, PAGE);
  return {
    items: items.map(row),
    cursor: items.length ? items[items.length - 1].seq : Math.max(0, Math.floor(Number(since)) || 0),
    more,
  };
}

// Returns { results: [...] } in the order of `items`, or { error }.
export async function putData(env, householdId, items) {
  if (!Array.isArray(items) || !items.length) return { results: [] };
  if (items.length > MAX_ITEMS) return { error: `Send at most ${MAX_ITEMS} items at a time.` };
  const { results: players } = await env.DB.prepare('SELECT id FROM players WHERE household_id = ? AND deleted_at IS NULL').bind(householdId).all();
  const mine = new Set(players.map((p) => p.id));
  for (const it of items) {
    if (!it || !mine.has(it.player)) return { error: 'That player isn’t in this household.' };
    if (!GAME.test(it.game || '') || !KEY.test(it.key || '')) return { error: 'Bad game or key.' };
    if (it.value !== null && typeof it.value !== 'string') return { error: 'Values are JSON text or null.' };
    if (!Number.isInteger(it.version) || it.version < 0) return { error: 'Bad version.' };
  }

  const results = [];
  for (const it of items) {
    // Only this one is refused, so it doesn't hold up the others.
    if (it.value !== null && tooBig(it.value)) { results.push({ error: 'That saved game is too big to keep in step.' }); continue; }
    const t = Date.now();
    let changes = 0;
    if (it.version === 0) {
      const { count } = await env.DB.prepare('SELECT COUNT(*) AS count FROM game_data WHERE player_id = ?').bind(it.player).first();
      if (count >= MAX_KEYS) { results.push({ error: 'This player has too much saved to keep in step.' }); continue; }
      const res = await env.DB.prepare(
        `INSERT INTO game_data (player_id, game, key, value, version, seq, updated_at)
         VALUES (?, ?, ?, ?, 1, ${NEXT_SEQ}, ?) ON CONFLICT DO NOTHING`,
      ).bind(it.player, it.game, it.key, it.value, t).run();
      changes = res.meta?.changes || 0;
    } else {
      const res = await env.DB.prepare(
        `UPDATE game_data SET value = ?, version = version + 1, seq = ${NEXT_SEQ}, updated_at = ?
         WHERE player_id = ? AND game = ? AND key = ? AND version = ?`,
      ).bind(it.value, t, it.player, it.game, it.key, it.version).run();
      changes = res.meta?.changes || 0;
    }
    if (changes) { results.push({ ok: true, version: it.version + 1 }); continue; }
    // Someone else wrote first (or the row is gone): send back what is stored.
    const cur = await env.DB.prepare('SELECT * FROM game_data WHERE player_id = ? AND game = ? AND key = ?').bind(it.player, it.game, it.key).first();
    results.push({ conflict: true, ...(cur ? row(cur) : { player: it.player, game: it.game, key: it.key, value: null, version: 0, updated: 0 }) });
  }
  return { results };
}

// Forgets a player's saved data (when they are removed from a household), or a
// whole household's. Each is a list of statements to run in one batch.
const keepCounter = (env) => env.DB.prepare(
  `INSERT INTO game_data_floor (id, seq) SELECT 1, COALESCE(MAX(seq), 0) FROM game_data WHERE true
   ON CONFLICT(id) DO UPDATE SET seq = MAX(seq, excluded.seq)`,
);
export const forgetPlayer = (env, playerId) => [
  keepCounter(env),
  env.DB.prepare('DELETE FROM game_data WHERE player_id = ?').bind(playerId),
];
export const forgetHousehold = (env, householdId) => [
  keepCounter(env),
  env.DB.prepare('DELETE FROM game_data WHERE player_id IN (SELECT id FROM players WHERE household_id = ?)').bind(householdId),
];
