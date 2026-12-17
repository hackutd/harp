DROP INDEX IF EXISTS idx_team_members_hackathon_user;

ALTER TABLE team_members DROP COLUMN IF EXISTS hackathon_id;
