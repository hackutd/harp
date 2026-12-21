DROP INDEX IF EXISTS idx_email_templates_hackathon_key;

ALTER TABLE email_templates DROP COLUMN IF EXISTS hackathon_id;
