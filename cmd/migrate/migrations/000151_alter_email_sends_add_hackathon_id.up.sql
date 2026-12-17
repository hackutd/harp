-- Send history belongs to a hackathon; its recipients follow.
ALTER TABLE email_sends
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE email_sends SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE email_sends
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
