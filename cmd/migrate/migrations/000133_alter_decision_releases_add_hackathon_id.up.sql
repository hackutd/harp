-- Decision releases belong to a hackathon; their items follow the release. The
-- current_hackathon_id() default lets the previous release keep inserting
-- while this is applied.
ALTER TABLE decision_releases
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE decision_releases SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE decision_releases
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_decision_releases_hackathon ON decision_releases (hackathon_id, created_at);
