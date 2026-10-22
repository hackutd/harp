DROP TRIGGER IF EXISTS trg_schedule_tags_updated_at ON schedule_tags;
DROP INDEX IF EXISTS idx_schedule_tags_name_lower;
DROP TABLE IF EXISTS schedule_tags;
