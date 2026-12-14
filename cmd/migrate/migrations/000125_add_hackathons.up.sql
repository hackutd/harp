-- One row per hackathon HARP has run or is setting up; every hackathon's data
-- hangs off it. Its name and dates are that hackathon's settings. Exactly one
-- is current: the one hackers, sponsors and admins work in.
CREATE TABLE IF NOT EXISTS hackathons (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    is_current BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hackathons_one_current ON hackathons (is_current) WHERE is_current;

CREATE TRIGGER trg_hackathons_updated_at
BEFORE UPDATE ON hackathons
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
