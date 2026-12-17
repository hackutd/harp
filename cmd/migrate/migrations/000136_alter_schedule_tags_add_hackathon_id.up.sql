-- Schedule tags belong to a hackathon, like the events that use them. The old
-- name index stays alongside it until a second hackathon can be created, so the
-- previous release keeps working while this is applied.
ALTER TABLE schedule_tags
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE schedule_tags SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE schedule_tags
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_schedule_tags_hackathon_name_lower ON schedule_tags (hackathon_id, lower(name));
