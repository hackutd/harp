DROP INDEX IF EXISTS idx_teams_hackathon_name;

ALTER TABLE teams DROP COLUMN IF EXISTS hackathon_id;
