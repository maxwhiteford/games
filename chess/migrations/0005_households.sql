-- Household accounts. A household signs in with one username and password and
-- has several users; each user is a row of `players` with the household's id.
-- The site creates all of this on first use (account/server/schema.js), so
-- running this file is optional. It is kept here as the record of the schema.

CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,      -- the username in lower case
  pw_hash TEXT NOT NULL,                  -- pbkdf2-sha256$iterations$salt$hash
  failed INTEGER NOT NULL DEFAULT 0,      -- wrong passwords in a row
  locked_until INTEGER NOT NULL DEFAULT 0,
  must_change INTEGER NOT NULL DEFAULT 0, -- set by scripts/reset-password.mjs
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie's token
  household_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_household ON sessions(household_id);

CREATE TABLE IF NOT EXISTS login_failures (
  ip TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  since INTEGER NOT NULL
);

-- The site also adds two columns to `players`: household_id TEXT (the
-- household a user belongs to) and deleted_at INTEGER, with an index on
-- household_id. They are not in this file because SQLite can't "ADD COLUMN IF
-- NOT EXISTS", and the site may already have added them, which would make this
-- migration fail.
