-- Each hackathon has its own judging tables. The old primary key (email,
-- table_number) stays alongside it until a second hackathon can be created, so
-- the previous release keeps working while this is applied.
ALTER TABLE jury_tables
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE jury_tables SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE jury_tables
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jury_tables_hackathon_email_table ON jury_tables (hackathon_id, email, table_number);
