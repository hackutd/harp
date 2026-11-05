-- The team a request was filed for: its name on the desk's cards and the
-- per-team cap. hardware_request_members still records who was on it then.
ALTER TABLE hardware_requests
    ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES teams(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_hardware_requests_team
    ON hardware_requests (team_id);
