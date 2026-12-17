DROP INDEX IF EXISTS idx_schedule_tags_hackathon_name_lower;

ALTER TABLE schedule_tags DROP COLUMN IF EXISTS hackathon_id;
