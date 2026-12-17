-- The walk-in queue belongs to a hackathon. UNIQUE (user_id) stays alongside
-- the new (hackathon_id, user_id) index until a second hackathon can be
-- created, so the previous release's ON CONFLICT (user_id) inserts keep working
-- meanwhile.
ALTER TABLE walk_ins
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE walk_ins SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE walk_ins
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_walk_ins_hackathon_user ON walk_ins (hackathon_id, user_id);
