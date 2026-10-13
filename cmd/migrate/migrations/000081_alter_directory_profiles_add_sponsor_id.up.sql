-- The company a sponsor's card belongs to, recorded each time they save it,
-- so the badge survives their sponsor access expiring.
ALTER TABLE directory_profiles ADD COLUMN IF NOT EXISTS sponsor_id UUID
    REFERENCES sponsors(id) ON DELETE SET NULL;
