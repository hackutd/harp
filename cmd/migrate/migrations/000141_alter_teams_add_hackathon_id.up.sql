-- Teams belong to a hackathon; their members, invites and what they filed
-- follow. The old name index stays alongside it until a second hackathon can be
-- created, so the previous release keeps working while this is applied.
ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE teams SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE teams
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_hackathon_name ON teams (hackathon_id, name);
