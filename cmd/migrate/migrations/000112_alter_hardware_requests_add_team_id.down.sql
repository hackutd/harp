DROP INDEX IF EXISTS idx_hardware_requests_team;
ALTER TABLE hardware_requests DROP COLUMN IF EXISTS team_id;
