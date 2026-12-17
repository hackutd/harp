-- Each hackathon has its own schedule.
ALTER TABLE schedule
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE schedule SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE schedule
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_schedule_hackathon ON schedule (hackathon_id, start_time);
