-- Sponsor access is granted per hackathon. The old email and domain indexes
-- stay alongside the new ones until a second hackathon can be created, so the
-- previous release keeps working while this is applied.
ALTER TABLE sponsor_access
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE sponsor_access SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE sponsor_access
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sponsor_access_hackathon_email ON sponsor_access (hackathon_id, email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sponsor_access_hackathon_domain ON sponsor_access (hackathon_id, domain);
