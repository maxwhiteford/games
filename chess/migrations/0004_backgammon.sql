-- Backgammon: ratings and games. Players are shared with Chess (players table).
-- backgammon/server/db.js also creates these on first use, so this file is
-- only needed for a fresh database set up with `npm run db:migrate:*`.

CREATE TABLE IF NOT EXISTS bg_ratings (
    player_id    TEXT PRIMARY KEY,
    rating       REAL NOT NULL DEFAULT 800,
    rd           REAL NOT NULL DEFAULT 350,
    games_played INTEGER NOT NULL DEFAULT 0,
    wins         INTEGER NOT NULL DEFAULT 0,
    losses       INTEGER NOT NULL DEFAULT 0,
    points_won   INTEGER NOT NULL DEFAULT 0,
    points_lost  INTEGER NOT NULL DEFAULT 0,
    updated_at   INTEGER NOT NULL
  );

CREATE TABLE IF NOT EXISTS bg_games (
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
  );

CREATE INDEX IF NOT EXISTS idx_bg_games_p0 ON bg_games(p0_id);

CREATE INDEX IF NOT EXISTS idx_bg_games_p1 ON bg_games(p1_id);

CREATE INDEX IF NOT EXISTS idx_bg_ratings_rating ON bg_ratings(rating DESC);
