-- Email templates are per hackathon. The old primary key (key) stays alongside
-- it until a second hackathon can be created, so the previous release keeps
-- working while this is applied.
ALTER TABLE email_templates
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE email_templates SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE email_templates
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_templates_hackathon_key ON email_templates (hackathon_id, key);
