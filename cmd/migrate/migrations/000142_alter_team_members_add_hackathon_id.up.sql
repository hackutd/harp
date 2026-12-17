-- One team per person per hackathon. hackathon_id is always the team's. The old
-- primary key (user_id) stays alongside it until a second hackathon can be
-- created, so the previous release keeps working while this is applied.
ALTER TABLE team_members
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE team_members SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE team_members
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_hackathon_user ON team_members (hackathon_id, user_id);
