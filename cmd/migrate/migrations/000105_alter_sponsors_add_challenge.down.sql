ALTER TABLE sponsors
    DROP COLUMN IF EXISTS challenge_prizes,
    DROP COLUMN IF EXISTS challenge_resources_url,
    DROP COLUMN IF EXISTS challenge_statement,
    DROP COLUMN IF EXISTS challenge_title;
