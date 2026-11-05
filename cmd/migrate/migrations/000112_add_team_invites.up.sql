-- Invites waiting on an answer. Accepting or declining deletes the row, so
-- every row here is pending and counts toward the team's cap.
CREATE TABLE IF NOT EXISTS team_invites (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id    UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    invitee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    inviter_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (team_id, invitee_id)
);

CREATE INDEX IF NOT EXISTS idx_team_invites_invitee
    ON team_invites (invitee_id);
