-- Directory connections are made per hackathon. The old pair index stays
-- alongside it until a second hackathon can be created, so the previous release
-- keeps working while this is applied.
ALTER TABLE directory_connections
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE directory_connections SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE directory_connections
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_directory_connections_hackathon_pair ON directory_connections (hackathon_id, LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
