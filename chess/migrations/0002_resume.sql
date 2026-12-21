-- Support resuming in-progress games.
-- In-progress games are stored in the existing `games` table with result = NULL.
-- `updated_at` lets us sort the "continue playing" list by most recent activity.

ALTER TABLE games ADD COLUMN updated_at INTEGER;

-- Backfill existing rows so ordering is stable for older games.
UPDATE games SET updated_at = COALESCE(finished_at, created_at) WHERE updated_at IS NULL;
