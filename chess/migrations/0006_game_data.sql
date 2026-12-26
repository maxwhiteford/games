-- Each household player's saved games, kept in step between devices
-- (account/server/data.js). The site creates this on first use
-- (account/server/schema.js), so running this file is optional.

CREATE TABLE IF NOT EXISTS game_data (
  player_id TEXT NOT NULL,
  game TEXT NOT NULL,              -- e.g. sudoku.v1
  key TEXT NOT NULL,               -- e.g. settings
  value TEXT,                      -- JSON, or NULL once deleted on a device
  version INTEGER NOT NULL,        -- goes up by one with every write
  seq INTEGER NOT NULL,            -- one counter for the whole table: what changed since
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, game, key)
);
CREATE INDEX IF NOT EXISTS idx_game_data_seq ON game_data(seq);
