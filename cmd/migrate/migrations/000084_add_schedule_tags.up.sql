-- Admin-defined schedule tags. Events still store tag names in schedule.tags
-- (the public schedule API is unchanged); this table gives each name a color
-- from the portal's preset palette and an order for menus and filters.
CREATE TABLE IF NOT EXISTS schedule_tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'gray',
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_schedule_tags_name_lower ON schedule_tags (lower(name));

CREATE TRIGGER trg_schedule_tags_updated_at
BEFORE UPDATE ON schedule_tags
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
