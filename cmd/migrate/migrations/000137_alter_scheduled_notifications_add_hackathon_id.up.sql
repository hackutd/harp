-- Scheduled pushes belong to a hackathon, like the schedule they follow.
ALTER TABLE scheduled_notifications
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE scheduled_notifications SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE scheduled_notifications
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
