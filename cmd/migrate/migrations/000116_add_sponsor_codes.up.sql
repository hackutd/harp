-- The codes in each pool. A claimed code keeps claimed_at even if its owner
-- is deleted, so it is never handed out twice. The unique owner keys hold
-- each hacker or team to one code per sponsor.
CREATE TABLE IF NOT EXISTS sponsor_codes (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sponsor_id UUID NOT NULL REFERENCES code_pools(sponsor_id) ON DELETE CASCADE,
    code       TEXT NOT NULL,
    user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    team_id    UUID REFERENCES teams(id) ON DELETE SET NULL,
    claimed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sponsor_id, code),
    UNIQUE (sponsor_id, user_id),
    UNIQUE (sponsor_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_sponsor_codes_free
    ON sponsor_codes (sponsor_id) WHERE claimed_at IS NULL;
