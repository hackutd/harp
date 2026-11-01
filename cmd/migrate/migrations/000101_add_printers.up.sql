-- The 3D printers at the print desk. Whether one is busy is derived from
-- print_jobs, never stored here.
CREATE TABLE IF NOT EXISTS printers (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    offline       BOOLEAN NOT NULL DEFAULT false,
    display_order INT NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_printers_updated_at
BEFORE UPDATE ON printers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
