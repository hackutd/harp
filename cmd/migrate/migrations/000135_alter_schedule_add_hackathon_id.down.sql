DROP INDEX IF EXISTS idx_schedule_hackathon;

ALTER TABLE schedule DROP COLUMN IF EXISTS hackathon_id;
