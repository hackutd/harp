-- Each hackathon has its own hacker links.
ALTER TABLE hacker_links
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE hacker_links SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE hacker_links
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
