-- A team's request to borrow hardware, from submission through approval (a
-- one-hour hold until pickup_by), checkout against a driver's license, and
-- return.
CREATE TABLE IF NOT EXISTS hardware_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id        UUID REFERENCES users(id) ON DELETE SET NULL,
    status              hardware_request_status NOT NULL DEFAULT 'pending',
    responses           JSONB NOT NULL DEFAULT '{}'::jsonb,
    decided_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at          TIMESTAMPTZ,
    pickup_by           TIMESTAMPTZ,
    decision_note       TEXT NOT NULL DEFAULT '',
    checked_out_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    checked_out_at      TIMESTAMPTZ,
    -- Whose driver's license the desk is holding; the number is never stored.
    license_user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
    license_slot        TEXT NOT NULL DEFAULT '',
    checkout_notes      TEXT NOT NULL DEFAULT '',
    returned_at         TIMESTAMPTZ,
    license_returned_at TIMESTAMPTZ,
    return_notes        TEXT NOT NULL DEFAULT '',
    -- When the team was told their pickup window lapsed; NULL until the
    -- sweep notices, and reset by a fresh approval.
    lapse_notified_at   TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hardware_requests_status
    ON hardware_requests (status, created_at);

CREATE TRIGGER trg_hardware_requests_updated_at
BEFORE UPDATE ON hardware_requests
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
