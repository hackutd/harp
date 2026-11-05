-- A sponsor's pool of codes for hackers (Lovable credits, NVIDIA codes). A
-- pool gives one code per hacker or one per team, either the moment a
-- checked-in hacker asks or after an organizer approves their request form.
CREATE TABLE IF NOT EXISTS code_pools (
    sponsor_id     UUID PRIMARY KEY REFERENCES sponsors(id) ON DELETE CASCADE,
    per_team       BOOLEAN NOT NULL DEFAULT false,
    needs_approval BOOLEAN NOT NULL DEFAULT false,
    title          TEXT NOT NULL DEFAULT '',
    description    TEXT NOT NULL DEFAULT '',
    link_url       TEXT NOT NULL DEFAULT '',
    -- The request form's questions, used only when needs_approval is set.
    request_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_code_pools_updated_at
BEFORE UPDATE ON code_pools
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
