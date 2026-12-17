-- Print jobs belong to a hackathon; their members follow.
ALTER TABLE print_jobs
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE print_jobs SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE print_jobs
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
