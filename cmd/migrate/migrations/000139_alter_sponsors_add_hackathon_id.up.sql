-- Sponsors are per hackathon. Their challenge, code pool, sponsor portal notes,
-- stars and booth shares follow their sponsor row.
ALTER TABLE sponsors
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE sponsors SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE sponsors
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
