-- The per-hackathon half of a directory card: the card itself (name, photo,
-- skills, contacts) stays with the user, while hiding, the welcome, team
-- preferences, title and sponsor company belong to one hackathon. Copied from
-- directory_profiles, whose columns stay until a second hackathon can be
-- created so the previous release keeps working while this is applied.
CREATE TABLE IF NOT EXISTS directory_memberships (
    hackathon_id     UUID NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pace             directory_pace,
    teammates_wanted SMALLINT CHECK (teammates_wanted BETWEEN 0 AND 3),
    title            TEXT,
    sponsor_id       UUID REFERENCES sponsors(id) ON DELETE SET NULL,
    hidden_by_admin  BOOLEAN NOT NULL DEFAULT false,
    hidden_by_self   BOOLEAN NOT NULL DEFAULT false,
    welcomed_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (hackathon_id, user_id)
);

CREATE TRIGGER trg_directory_memberships_updated_at
    BEFORE UPDATE ON directory_memberships FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

INSERT INTO directory_memberships
    (hackathon_id, user_id, pace, teammates_wanted, title, sponsor_id, hidden_by_admin, hidden_by_self, welcomed_at, created_at)
SELECT current_hackathon_id(), user_id, pace, teammates_wanted, title, sponsor_id, hidden_by_admin, hidden_by_self, welcomed_at, created_at
FROM directory_profiles
ON CONFLICT DO NOTHING;
