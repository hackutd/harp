DROP INDEX IF EXISTS idx_applications_hackathon_user;

ALTER TABLE applications DROP COLUMN IF EXISTS hackathon_id;
