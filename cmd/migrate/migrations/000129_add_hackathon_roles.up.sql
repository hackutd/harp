-- Admin and sponsor are roles in one hackathon; with no row here a user is a
-- hacker in it. super_admin is global and never has a row. users.role mirrors
-- the current hackathon's row (or super_admin), so everything that checks a
-- role reads it from there.
CREATE TABLE IF NOT EXISTS hackathon_roles (
    hackathon_id UUID NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         user_role NOT NULL CHECK (role IN ('admin', 'sponsor')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (hackathon_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_hackathon_roles_user ON hackathon_roles (user_id);

CREATE TRIGGER trg_hackathon_roles_updated_at
BEFORE UPDATE ON hackathon_roles
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
