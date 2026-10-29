-- Everyone on the team behind a hardware request, the requester included.
-- Each of them sees the request and hears about its decision.
CREATE TABLE IF NOT EXISTS hardware_request_members (
    request_id UUID NOT NULL REFERENCES hardware_requests(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (request_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_hardware_request_members_user
    ON hardware_request_members (user_id);
