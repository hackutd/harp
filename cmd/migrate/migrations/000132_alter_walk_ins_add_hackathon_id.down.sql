DROP INDEX IF EXISTS idx_walk_ins_hackathon_user;

ALTER TABLE walk_ins DROP COLUMN IF EXISTS hackathon_id;
