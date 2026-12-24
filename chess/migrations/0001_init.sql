-- Knight School Chess — initial schema
-- Players are identified by an anonymous device token (no auth in v1).

CREATE TABLE IF NOT EXISTS players (
  id            TEXT PRIMARY KEY,              -- device token (uuid)
  display_name  TEXT NOT NULL DEFAULT 'Anonymous Knight',
  rating        REAL NOT NULL DEFAULT 800,     -- Elo rating
  rd            REAL NOT NULL DEFAULT 350,      -- rating deviation (Glicko-style confidence)
  games_played  INTEGER NOT NULL DEFAULT 0,
  wins          INTEGER NOT NULL DEFAULT 0,
  losses        INTEGER NOT NULL DEFAULT 0,
  draws         INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,              -- unix ms
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
  id            TEXT PRIMARY KEY,              -- game / room id
  mode          TEXT NOT NULL,                 -- 'ai' | 'pvp'
  white_id      TEXT,                          -- player id (NULL if AI)
  black_id      TEXT,                          -- player id (NULL if AI)
  white_name    TEXT,
  black_name    TEXT,
  ai_level      INTEGER,                       -- search depth used by AI (NULL for pvp)
  result        TEXT,                          -- '1-0' | '0-1' | '1/2-1/2' | NULL if unfinished
  pgn           TEXT,                          -- move list
  white_rating_before REAL,
  black_rating_before REAL,
  white_rating_after  REAL,
  black_rating_after  REAL,
  created_at    INTEGER NOT NULL,
  finished_at   INTEGER
);

CREATE INDEX IF NOT EXISTS idx_games_white ON games(white_id);
CREATE INDEX IF NOT EXISTS idx_games_black ON games(black_id);
CREATE INDEX IF NOT EXISTS idx_players_rating ON players(rating DESC);
