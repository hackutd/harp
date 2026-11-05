-- A sponsor's optional challenge track; a sponsor has one iff challenge_title <> ''.
ALTER TABLE sponsors
    ADD COLUMN challenge_title TEXT NOT NULL DEFAULT '',
    ADD COLUMN challenge_statement TEXT NOT NULL DEFAULT '',
    ADD COLUMN challenge_resources_url TEXT NOT NULL DEFAULT '',
    ADD COLUMN challenge_prizes JSONB NOT NULL DEFAULT '[]'::jsonb;
