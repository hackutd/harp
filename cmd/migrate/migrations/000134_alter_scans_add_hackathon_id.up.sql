-- Scans belong to a hackathon: a check-in, meal or points scan counts in the
-- year it was made. The old once-per-type index (user_id, scan_type) stays
-- alongside it until a second hackathon can be created, so the previous release
-- keeps working while this is applied.
ALTER TABLE scans
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE scans SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE scans
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_scans_hackathon_user_scan_type_once ON scans (hackathon_id, user_id, scan_type) WHERE NOT repeatable;
