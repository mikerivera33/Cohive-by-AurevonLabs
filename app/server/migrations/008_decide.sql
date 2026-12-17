-- Group decisions on a trip: proposed date ranges + who can make each,
-- a per-person budget cap and a vote-by date. Shape and rules live in
-- src/engine/decide.ts (sanitizeDecide / applyDecide); the column is read
-- through sanitizeDecide, so an empty object is a valid starting state.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS decide jsonb NOT NULL DEFAULT '{}'::jsonb;
