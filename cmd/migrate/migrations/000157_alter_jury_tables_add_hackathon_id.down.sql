DROP INDEX IF EXISTS idx_jury_tables_hackathon_email_table;

ALTER TABLE jury_tables DROP COLUMN IF EXISTS hackathon_id;
