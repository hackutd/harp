-- Hardware requests belong to a hackathon; their lines and members follow.
ALTER TABLE hardware_requests
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE hardware_requests SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE hardware_requests
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
