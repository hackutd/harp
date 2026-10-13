-- How many more teammates the hacker is looking for. Teams are capped at 4,
-- so 0 to 3; NULL when they haven't said.
ALTER TABLE directory_profiles ADD COLUMN IF NOT EXISTS teammates_wanted SMALLINT
    CHECK (teammates_wanted BETWEEN 0 AND 3);
