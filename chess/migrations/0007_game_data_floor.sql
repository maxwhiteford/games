-- The highest `seq` of any deleted game_data row (one row, id 1), so the
-- counter never goes backwards when a player is removed
-- (account/server/data.js). The site creates this on first use
-- (account/server/schema.js), so running this file is optional.

CREATE TABLE IF NOT EXISTS game_data_floor (id INTEGER PRIMARY KEY, seq INTEGER NOT NULL);
