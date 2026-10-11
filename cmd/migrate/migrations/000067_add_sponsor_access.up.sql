-- Who may sign in as a sponsor. Each row grants one exact email or a whole
-- email domain (stored without the @) until expires_at, on behalf of a sponsor.
CREATE TABLE IF NOT EXISTS sponsor_access (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sponsor_id UUID NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    email CITEXT UNIQUE,
    domain CITEXT UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT sponsor_access_email_or_domain CHECK ((email IS NULL) <> (domain IS NULL))
);

CREATE TRIGGER trg_sponsor_access_updated_at
BEFORE UPDATE ON sponsor_access
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
