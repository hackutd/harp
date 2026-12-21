-- A template's saved versions belong to its hackathon.
ALTER TABLE email_template_versions
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE email_template_versions SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE email_template_versions
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_template_versions_hackathon_key ON email_template_versions (hackathon_id, template_key, created_at DESC);
