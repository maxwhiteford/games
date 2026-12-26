// Backgammon's tables in the site's D1 database (shared with Chess).
//
// Players are the same as Chess's (the `players` table: one anonymous id per
// device and one name), so a name chosen in either game shows in both.
// Ratings are separate: being good at chess says little about backgammon.
//
// The tables are created on first use, so a deploy needs no extra step.
// chess/migrations/0004_backgammon.sql holds the same SQL for the record.

import { randomName } from '../js/names.js';

export const DEFAULT_RATING = 800;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS bg_ratings (
    player_id    TEXT PRIMARY KEY,
    rating       REAL NOT NULL DEFAULT 800,
    rd           REAL NOT NULL DEFAULT 350,
    games_played INTEGER NOT NULL DEFAULT 0,
    wins         INTEGER NOT NULL DEFAULT 0,
    losses       INTEGER NOT NULL DEFAULT 0,
    points_won   INTEGER NOT NULL DEFAULT 0,
    points_lost  INTEGER NOT NULL DEFAULT 0,
    updated_at   INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bg_games (
    id         TEXT PRIMARY KEY,
    mode       TEXT NOT NULL,
    p0_id      TEXT,
    p1_id      TEXT,
    p0_name    TEXT,
    p1_name    TEXT,
    level      INTEGER,
    winner     INTEGER,
    kind       TEXT,
    points     INTEGER,
    cube       INTEGER NOT NULL DEFAULT 0,
    turns      INTEGER NOT NULL DEFAULT 0,
    p0_before  REAL,
    p1_before  REAL,
    p0_after   REAL,
    p1_after   REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    finished_at INTEGER
  )`,
  'CREATE INDEX IF NOT EXISTS idx_bg_games_p0 ON bg_games(p0_id)',
  'CREATE INDEX IF NOT EXISTS idx_bg_games_p1 ON bg_games(p1_id)',
  'CREATE INDEX IF NOT EXISTS idx_bg_ratings_rating ON bg_ratings(rating DESC)',
];

let ready = null;
export function ensureSchema(env) {
  if (!ready) ready = env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql))).catch((err) => { ready = null; throw err; });
  return ready;
}

// Makes sure the player exists. The name is only changed when `name` is
// given (when they rename themselves), so Chess and Backgammon never fight
// over it.
export async function ensurePlayer(env, id, name) {
  await ensureSchema(env);
  const t = Date.now();
  let row = await env.DB.prepare('SELECT id, display_name FROM players WHERE id = ?').bind(id).first();
  if (!row) {
    await env.DB.prepare('INSERT INTO players (id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .bind(id, name || randomName(), t, t).run();
  } else if (name && name !== row.display_name) {
    await env.DB.prepare('UPDATE players SET display_name = ?, updated_at = ? WHERE id = ?').bind(name, t, id).run();
  }
  await env.DB.prepare('INSERT OR IGNORE INTO bg_ratings (player_id, rating, updated_at) VALUES (?, ?, ?)')
    .bind(id, DEFAULT_RATING, t).run();
  return getPlayer(env, id);
}

export function getPlayer(env, id) {
  return env.DB.prepare(
    `SELECT p.id, p.display_name, r.rating, r.rd, r.games_played, r.wins, r.losses, r.points_won, r.points_lost
     FROM players p JOIN bg_ratings r ON r.player_id = p.id WHERE p.id = ?`
  ).bind(id).first();
}

// Adds a finished game to a player's record.
export function recordFor(env, id, { rating, rd, won, points }) {
  return env.DB.prepare(
    `UPDATE bg_ratings SET rating = ?, rd = ?, games_played = games_played + 1,
       wins = wins + ?, losses = losses + ?, points_won = points_won + ?, points_lost = points_lost + ?, updated_at = ?
     WHERE player_id = ?`
  ).bind(rating, rd, won ? 1 : 0, won ? 0 : 1, won ? points : 0, won ? 0 : points, Date.now(), id);
}
