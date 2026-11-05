-- A request for a code from a pool that needs approval. member_ids is who was
-- on the team when it was sent, so organizers are warned when someone asks
-- again, alone or on another team.
CREATE TABLE IF NOT EXISTS code_requests (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sponsor_id   UUID NOT NULL REFERENCES code_pools(sponsor_id) ON DELETE CASCADE,
    team_id      UUID REFERENCES teams(id) ON DELETE SET NULL,
    requester_id UUID REFERENCES users(id) ON DELETE SET NULL,
    member_ids   UUID[] NOT NULL DEFAULT '{}',
    responses    JSONB NOT NULL DEFAULT '{}'::jsonb,
    status       code_request_status NOT NULL DEFAULT 'pending',
    note         TEXT NOT NULL DEFAULT '',
    decided_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at   TIMESTAMPTZ,
    code_id      UUID REFERENCES sponsor_codes(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_code_requests_status
    ON code_requests (status, created_at);

CREATE TRIGGER trg_code_requests_updated_at
BEFORE UPDATE ON code_requests
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
