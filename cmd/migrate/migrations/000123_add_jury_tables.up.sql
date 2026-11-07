-- One row per person per judging table, replaced whenever the jury's export
-- is imported. There is no user_id: people match their account by email when
-- read, so someone who signs up after the import still sees their table.
CREATE TABLE jury_tables (
    email CITEXT NOT NULL,
    table_number TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    project TEXT NOT NULL DEFAULT '',
    devpost_url TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (email, table_number)
);
