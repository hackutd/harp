DROP INDEX IF EXISTS idx_print_jobs_team;
ALTER TABLE print_jobs DROP COLUMN IF EXISTS team_id;
