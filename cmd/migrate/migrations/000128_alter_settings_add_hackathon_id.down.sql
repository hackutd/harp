DROP INDEX IF EXISTS idx_settings_hackathon_key;

ALTER TABLE settings DROP COLUMN IF EXISTS hackathon_id;
