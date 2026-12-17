DROP INDEX IF EXISTS idx_email_template_versions_hackathon_key;

ALTER TABLE email_template_versions DROP COLUMN IF EXISTS hackathon_id;
