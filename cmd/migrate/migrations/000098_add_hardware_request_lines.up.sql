-- One item on a hardware request, with how many were asked for, held by the
-- approval, handed over at checkout and brought back. A line added at the desk
-- has requested = 0.
CREATE TABLE IF NOT EXISTS hardware_request_lines (
    request_id  UUID NOT NULL REFERENCES hardware_requests(id) ON DELETE CASCADE,
    item_id     UUID NOT NULL REFERENCES hardware_items(id) ON DELETE RESTRICT,
    requested   INT NOT NULL DEFAULT 0 CHECK (requested >= 0),
    approved    INT NOT NULL DEFAULT 0 CHECK (approved >= 0),
    checked_out INT NOT NULL DEFAULT 0 CHECK (checked_out >= 0),
    returned    INT NOT NULL DEFAULT 0 CHECK (returned >= 0 AND returned <= checked_out),
    PRIMARY KEY (request_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_hardware_request_lines_item
    ON hardware_request_lines (item_id);
