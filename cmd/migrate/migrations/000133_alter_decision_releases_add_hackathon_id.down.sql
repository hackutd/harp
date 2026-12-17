DROP INDEX IF EXISTS idx_decision_releases_hackathon;

ALTER TABLE decision_releases DROP COLUMN IF EXISTS hackathon_id;
