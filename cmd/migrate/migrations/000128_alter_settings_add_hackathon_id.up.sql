-- Settings belong to a hackathon. UNIQUE (key) stays alongside the new
-- (hackathon_id, key) index until a second hackathon can be created, so the
-- previous release's ON CONFLICT (key) upserts keep working meanwhile.
ALTER TABLE settings
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE settings SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE settings
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_hackathon_key ON settings (hackathon_id, key);
