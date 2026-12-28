// Households, sessions and saved game data, and the columns that turn Chess's
// `players` table into each household's users. Created on first use, so a
// deploy needs no database step; chess/migrations/0005_households.sql,
// 0006_game_data.sql and 0007_game_data_floor.sql have the same SQL.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS households (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_key TEXT NOT NULL UNIQUE,
    pw_hash TEXT NOT NULL,
    failed INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    must_change INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    household_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sessions_household ON sessions(household_id)',
  `CREATE TABLE IF NOT EXISTS login_failures (
    ip TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    since INTEGER NOT NULL
  )`,
  // Each player's saved games, kept in step between devices (see data.js).
  `CREATE TABLE IF NOT EXISTS game_data (
    player_id TEXT NOT NULL,
    game TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT,
    version INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (player_id, game, key)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_game_data_seq ON game_data(seq)',
  // One row: the highest `seq` of any deleted row, so the counter never goes back.
  'CREATE TABLE IF NOT EXISTS game_data_floor (id INTEGER PRIMARY KEY, seq INTEGER NOT NULL)',
];

// Columns added to `players` (SQLite has no ADD COLUMN IF NOT EXISTS).
const PLAYER_COLUMNS = { household_id: 'TEXT', deleted_at: 'INTEGER' };

let ready = null;
export function ensureSchema(env) {
  if (!ready) {
    ready = (async () => {
      await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
      const { results } = await env.DB.prepare('PRAGMA table_info(players)').all();
      const have = new Set(results.map((c) => c.name));
      for (const [name, type] of Object.entries(PLAYER_COLUMNS)) {
        if (have.has(name)) continue;
        // Two requests arriving together on a fresh deploy can both try to add
        // the column: whichever loses finds it already there, which is fine.
        try {
          await env.DB.prepare(`ALTER TABLE players ADD COLUMN ${name} ${type}`).run();
        } catch (err) {
          if (!/duplicate column/i.test(String(err?.message || err))) throw err;
        }
      }
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_players_household ON players(household_id)').run();
    })().catch((err) => { ready = null; throw err; });
  }
  return ready;
}
