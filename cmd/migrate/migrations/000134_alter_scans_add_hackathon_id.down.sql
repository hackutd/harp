DROP INDEX IF EXISTS uq_scans_hackathon_user_scan_type_once;

ALTER TABLE scans DROP COLUMN IF EXISTS hackathon_id;
