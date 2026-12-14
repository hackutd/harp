-- The current hackathon's id, for column defaults: a row inserted without a
-- hackathon lands in the current one, so a release from before a table was
-- scoped keeps working once its migration is applied.
CREATE OR REPLACE FUNCTION current_hackathon_id()
RETURNS UUID
LANGUAGE sql STABLE AS $$
    SELECT id FROM hackathons WHERE is_current
$$;
