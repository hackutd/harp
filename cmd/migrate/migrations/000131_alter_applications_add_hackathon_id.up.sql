-- Applications belong to a hackathon, so a returning hacker can apply again.
-- Reviews and decision release items follow their application. UNIQUE (user_id)
-- stays alongside the new (hackathon_id, user_id) index until a second
-- hackathon can be created, so the previous release's ON CONFLICT (user_id)
-- upserts keep working meanwhile.
ALTER TABLE applications
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE applications SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE applications
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_applications_hackathon_user ON applications (hackathon_id, user_id);
