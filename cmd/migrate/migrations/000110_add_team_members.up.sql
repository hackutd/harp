-- Who is on each team. user_id is the key, so a hacker is on one team at most.
CREATE TABLE IF NOT EXISTS team_members (
    user_id   UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    team_id   UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_members_team
    ON team_members (team_id);
