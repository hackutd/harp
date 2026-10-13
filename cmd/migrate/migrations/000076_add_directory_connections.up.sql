-- Connect requests between directory members. One row per pair, whichever
-- side asked first. A declined request is kept so the requester keeps
-- seeing it as pending and cannot re-send it.
CREATE TABLE IF NOT EXISTS directory_connections (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       directory_connection_status NOT NULL DEFAULT 'pending',
    note         TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    responded_at TIMESTAMPTZ,
    CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_directory_connections_pair
    ON directory_connections (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX IF NOT EXISTS idx_directory_connections_addressee
    ON directory_connections (addressee_id, status);
CREATE INDEX IF NOT EXISTS idx_directory_connections_requester
    ON directory_connections (requester_id, status);
