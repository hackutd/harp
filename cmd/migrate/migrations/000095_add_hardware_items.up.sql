-- The hardware organizers lend out. Held, checked out and remaining counts are
-- derived from hardware_request_lines, never stored here.
CREATE TABLE IF NOT EXISTS hardware_items (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name               TEXT NOT NULL,
    category           TEXT NOT NULL DEFAULT '',
    description        TEXT NOT NULL DEFAULT '',
    part_number        TEXT NOT NULL DEFAULT '',
    quantity           INT NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    -- Consumables (wires, resistors, batteries) are handed out, not lent.
    consumable         BOOLEAN NOT NULL DEFAULT false,
    hidden             BOOLEAN NOT NULL DEFAULT false,
    photo_data         TEXT NOT NULL DEFAULT '',
    photo_content_type TEXT NOT NULL DEFAULT '',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_hardware_items_updated_at
BEFORE UPDATE ON hardware_items
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
