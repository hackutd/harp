DROP INDEX IF EXISTS idx_directory_connections_hackathon_pair;

ALTER TABLE directory_connections DROP COLUMN IF EXISTS hackathon_id;
