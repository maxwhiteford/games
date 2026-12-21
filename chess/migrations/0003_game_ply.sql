-- Track each game's half-move count (ply) so autosaves can be made monotonic:
-- the worker only lets a save advance a game's PGN when its ply is >= the
-- stored ply, so a stale/out-of-order save can never rewind the saved moves
-- (e.g. the same in-progress game open in two tabs).

ALTER TABLE games ADD COLUMN ply INTEGER NOT NULL DEFAULT 0;
